import { NextResponse } from "next/server";
import { getAdminClient } from "@/lib/supabase-admin";
import { analyserNotification, prestataireActif } from "@/lib/billing/provider";

/**
 * Notifications de paiement des prestataires (Wave, Orange Money).
 *
 * C'est le SEUL endroit du systeme ou une facture peut devenir "payee" sans
 * intervention humaine. Il ne peut donc accepter que des notifications dont la
 * signature est verifiee par le prestataire lui-meme :
 *
 *  - pas de prestataire configure  -> 503, on ne traite rien ;
 *  - signature absente ou fausse   -> 401, on ne touche a rien ;
 *  - notification illisible        -> 400 ;
 *  - montant ou devise different de la facture -> 422, on refuse le rapprochement ;
 *  - deja payee                    -> 200, l'operation est idempotente.
 *
 * Une redirection de navigateur (success_url) n'arrive jamais ici : le client
 * peut la forger. Seul compte ce que le prestataire signe.
 */

/** Un corps de notification est un petit objet JSON ou formulaire. */
const CORPS_MAX = 64 * 1024;

/** References acceptees dans une requete de base : evite d'injecter un filtre. */
const REFERENCE_SURE = /^[A-Za-z0-9_-]{1,80}$/;

/** Seuls ces statuts peuvent devenir « payee ». */
const SOLVABLE = new Set(["open", "uncollectible"]);

type LigneFacture = {
  id: string;
  number: string;
  status: string;
  amount_cents: number;
  currency: string;
  issued_at: string;
  provider_invoice_ref: string | null;
};

/** Signature portee dans l'en-tete, ou, a defaut, dans le corps. */
function signatureRecue(entete: string | null, corps: string): string | null {
  if (entete && entete.trim()) return entete.trim();
  const texte = corps.trim();
  if (texte.startsWith("{")) {
    try {
      const objet = JSON.parse(texte) as Record<string, unknown>;
      const valeur = objet.signature;
      if (typeof valeur === "string" && valeur.trim()) return valeur.trim();
    } catch {
      return null;
    }
    return null;
  }
  for (const cle of ["signature", "Signature", "sig"]) {
    const valeur = new URLSearchParams(texte).get(cle);
    if (valeur && valeur.trim()) return valeur.trim();
  }
  return null;
}

export async function POST(request: Request) {
  const prestataire = prestataireActif();
  if (!prestataire.estConfigure) {
    // Aucun prestataire, ou choisi mais incomplet : on refuse franchement, pour
    // que personne ne croie avoir encaisse.
    return NextResponse.json(
      { error: "Aucun prestataire de paiement n'est configuré. Notification ignorée." },
      { status: 503 },
    );
  }

  const annonce = Number(request.headers.get("content-length") ?? "0");
  if (Number.isFinite(annonce) && annonce > CORPS_MAX) {
    return NextResponse.json({ error: "Notification trop volumineuse." }, { status: 413 });
  }

  // Le corps doit rester BRUT : une signature porte sur les octets exacts
  // envoyes, pas sur un objet re-serialise.
  const corps = await request.text();
  if (corps.length > CORPS_MAX) {
    return NextResponse.json({ error: "Notification trop volumineuse." }, { status: 413 });
  }

  const signature = signatureRecue(request.headers.get(prestataire.enteteSignature), corps);
  if (!prestataire.verifierNotification(corps, signature)) {
    console.warn("[mgs-billing] Notification rejetee : signature invalide ou absente.", {
      prestataire: prestataire.id,
      signature_recue: Boolean(signature),
    });
    return NextResponse.json({ error: "Signature invalide." }, { status: 401 });
  }

  // La signature est valide : on peut enfin lire ce que le prestataire dit.
  const evenement = analyserNotification(prestataire, corps);
  if (!evenement) {
    return NextResponse.json({ error: "Notification illisible." }, { status: 400 });
  }

  const referenceEvenement = REFERENCE_SURE.test(evenement.idPrestataire) ? evenement.idPrestataire : null;
  const referenceFacture =
    evenement.referenceClient && REFERENCE_SURE.test(evenement.referenceClient)
      ? evenement.referenceClient
      : null;
  if (!referenceEvenement && !referenceFacture) {
    return NextResponse.json({ error: "Notification sans référence exploitable." }, { status: 400 });
  }

  if (
    evenement.reussi &&
    (evenement.montantCents === null || !evenement.devise || !/^[A-Z]{3}$/.test(evenement.devise))
  ) {
    console.warn("[mgs-billing] Notification de paiement sans montant ou devise vérifiable.", {
      prestataire: prestataire.id,
      reference: evenement.idPrestataire,
    });
    return NextResponse.json({ error: "Montant ou devise manquant dans la notification." }, { status: 422 });
  }

  const supabase = getAdminClient();
  let requeteFacture = supabase
    .from("billing_invoices")
    .select("id,number,status,amount_cents,currency,issued_at,provider_invoice_ref");

  // Le numéro client est une référence unique à notre facture. Ne pas joindre
  // ce filtre par OR à l'identifiant du prestataire : une collision entre les
  // deux domaines de références pourrait rapprocher un paiement à la mauvaise
  // facture. Sans numéro client, la référence prestataire doit désigner une
  // seule facture.
  if (referenceFacture) {
    requeteFacture = requeteFacture.eq("number", referenceFacture);
  } else if (referenceEvenement) {
    requeteFacture = requeteFacture.eq("provider_invoice_ref", referenceEvenement);
  }

  const { data: trouvees, error: erreurFacture } = await requeteFacture.limit(2);

  if (erreurFacture) {
    console.error("[mgs-billing] Rapprochement de la facture impossible.", erreurFacture.message);
    return NextResponse.json({ error: "Service momentanément indisponible" }, { status: 503 });
  }

  if (trouvees && trouvees.length > 1) {
    console.error("[mgs-billing] Référence prestataire associée à plusieurs factures.", {
      prestataire: prestataire.id,
      reference: evenement.idPrestataire,
    });
    return NextResponse.json({ error: "Référence de paiement ambiguë." }, { status: 409 });
  }

  const facture = (trouvees?.[0] as LigneFacture | undefined) ?? null;
  if (!facture) {
    // La notification est authentique mais ne correspond a aucune facture. On
    // le signale (le prestataire reessaiera, et le journal garde la trace) sans
    // jamais creer une facture pour l'occasion.
    console.warn("[mgs-billing] Notification authentifiee sans facture correspondante.", {
      prestataire: prestataire.id,
      reference: evenement.idPrestataire,
      reference_facture: evenement.referenceClient,
    });
    return NextResponse.json({ error: "Facture introuvable." }, { status: 404 });
  }

  if (!evenement.reussi) {
    // Le prestataire dit que l'argent n'est pas entre. La facture reste
    // ouverte : c'est l'issue normale d'un abandon ou d'un echec.
    return NextResponse.json({ recu: true, applique: false, motif: "Paiement non abouti" });
  }

  const ligne = facture;
  if (ligne.status === "paid") {
    return NextResponse.json({ recu: true, applique: true, facture: ligne.number, deja: true });
  }

  // Une facture annulee ou encore brouillon ne se solde pas sur notification :
  // si l'argent est bien arrive, le proprietaire le constate et le traite a la
  // main. Le systeme ne « regularise » rien tout seul.
  if (!SOLVABLE.has(ligne.status)) {
    console.warn("[mgs-billing] Notification authentifiee sur une facture non payable.", {
      facture: ligne.number,
      statut: ligne.status,
    });
    return NextResponse.json({ error: "Facture dans un statut qui ne se règle pas." }, { status: 409 });
  }

  // Un montant annonce qui ne correspond pas a la facture ne peut pas etre
  // rapproche : on refuse plutot que de solder la mauvaise facture.
  if (evenement.montantCents !== null && evenement.montantCents !== ligne.amount_cents) {
    console.error("[mgs-billing] Montant de la notification different de la facture.", {
      facture: ligne.number,
      annonce: evenement.montantCents,
      attendu: ligne.amount_cents,
    });
    return NextResponse.json({ error: "Montant incohérent avec la facture." }, { status: 422 });
  }
  if (evenement.devise && evenement.devise !== ligne.currency.toUpperCase()) {
    console.error("[mgs-billing] Devise de la notification differente de la facture.", {
      facture: ligne.number,
      annonce: evenement.devise,
      attendu: ligne.currency,
    });
    return NextResponse.json({ error: "Devise incohérente avec la facture." }, { status: 422 });
  }

  // La contrainte de la table refuse une date de reglement antérieure a
  // l'emission : on retient donc la date du prestataire quand elle est
  // plausible, et l'instant present sinon.
  const payeLe = dateDeReglement(evenement.date, ligne.issued_at);

  // Le statut attendu est dans la requete : si deux notifications arrivent
  // ensemble, une seule solde la facture, l'autre est un doublon sans effet.
  const { data: ecrites, error: erreurEcriture } = await supabase
    .from("billing_invoices")
    .update({
      status: "paid",
      paid_at: payeLe,
      provider_invoice_ref: evenement.idPrestataire,
    })
    .eq("id", ligne.id)
    .eq("status", ligne.status)
    .select("id");

  if (erreurEcriture) {
    console.error("[mgs-billing] Facture non soldee.", erreurEcriture.message);
    return NextResponse.json({ error: "Service momentanément indisponible" }, { status: 503 });
  }
  if (!ecrites?.length) {
    return NextResponse.json({ recu: true, applique: true, facture: ligne.number, deja: true });
  }

  return NextResponse.json({ recu: true, applique: true, facture: ligne.number });
}

function dateDeReglement(dateAnnoncee: string | null, emiseLe: string): string {
  const maintenant = new Date().toISOString();
  if (!dateAnnoncee) return maintenant;
  const instant = Date.parse(dateAnnoncee);
  if (!Number.isFinite(instant)) return maintenant;
  const annoncee = new Date(instant).toISOString();
  return Date.parse(annoncee) >= Date.parse(emiseLe) ? annoncee : maintenant;
}
