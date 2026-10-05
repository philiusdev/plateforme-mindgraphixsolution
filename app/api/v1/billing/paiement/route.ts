import { NextResponse } from "next/server";
import { authenticateSite } from "@/lib/site-auth";
import { prestataireActif, situationFacturation } from "@/lib/billing/provider";

/**
 * Ouverture d'un paiement mobile money pour une facture de l'espace appelant.
 *
 * Cette route demarre un paiement, elle ne le constate jamais. Elle renvoie
 * l'adresse a laquelle le client doit se rendre (Wave, Orange Money), et
 * n'ecrit qu'une seule chose en base : la reference du prestataire, qui
 * permettra de rapprocher la notification. Le statut d'une facture ne bouge
 * qu'apres une notification signee, traitee par `/api/v1/billing/notification`.
 *
 * Regles tenues ici :
 *  - le montant vient de la base, jamais du client ;
 *  - la facture doit appartenir au tenant de la cle appelante ;
 *  - un prestataire incomplet n'est pas une panne : la route l'explique et
 *    refuse, avec 200 et `pay_url: null`, pour que la boutique affiche un
 *    reglement a la main au lieu d'une erreur.
 */

type Facture = {
  id: string;
  number: string;
  status: string;
  amount_cents: number;
  currency: string;
};

/** Seules ces factures se reglent en ligne. Une facture annulee ne se paie pas. */
const PAYABLE = new Set(["open", "uncollectible"]);

export async function POST(request: Request) {
  const auth = await authenticateSite(request, { autoriserFacturation: true });
  if ("error" in auth) {
    return NextResponse.json({ error: auth.error }, { status: auth.status });
  }

  const { siteId, tenantId, supabase } = auth;
  const prestataire = prestataireActif();
  const situation = situationFacturation();

  if (!prestataire.estConfigure) {
    return NextResponse.json(
      {
        pay_url: null,
        can_pay_online: false,
        billing_message: situation.message,
      },
      { status: 200 },
    );
  }

  const corps = (await request.json().catch(() => null)) as
    | { invoice_id?: unknown; number?: unknown }
    | null;
  const invoiceId = typeof corps?.invoice_id === "string" ? corps.invoice_id : null;
  const number = typeof corps?.number === "string" ? corps.number : null;
  if (!invoiceId && !number) {
    return NextResponse.json({ error: "Indiquez la facture à payer." }, { status: 400 });
  }

  let requete = supabase
    .from("billing_invoices")
    .select("id,number,status,amount_cents,currency")
    .eq("tenant_id", tenantId);
  requete = invoiceId ? requete.eq("id", invoiceId) : requete.eq("number", number as string);

  const { data: factures, error: erreurFacture } = await requete.limit(1);
  if (erreurFacture) {
    console.error("[mgs-billing] Lecture de la facture impossible.", erreurFacture.message);
    return NextResponse.json({ error: "Service momentanément indisponible" }, { status: 503 });
  }

  const facture = (factures?.[0] as Facture | undefined) ?? null;
  if (!facture) {
    // Pas de fuite d'information : une facture d'un autre espace n'existe pas,
    // pour l'appelant comme pour le service.
    return NextResponse.json({ error: "Facture introuvable." }, { status: 404 });
  }
  if (!PAYABLE.has(facture.status)) {
    return NextResponse.json(
      { error: `La facture ${facture.number} n’est pas payable en ligne (statut : ${facture.status}).` },
      { status: 409 },
    );
  }
  if (facture.amount_cents <= 0) {
    return NextResponse.json({ error: "Cette facture n’a aucun montant à régler." }, { status: 409 });
  }

  // Adresse de retour : la boutique elle-meme, sinon le client finirait chez une
  // page d'erreur du prestataire.
  const { data: site, error: erreurSite } = await supabase
    .from("sites")
    .select("url")
    .eq("id", siteId)
    .maybeSingle();
  if (erreurSite) {
    console.error("[mgs-billing] Lecture du site impossible.", erreurSite.message);
    return NextResponse.json({ error: "Service momentanément indisponible" }, { status: 503 });
  }
  if (!site?.url) {
    return NextResponse.json(
      { error: "Paiement en ligne indisponible : l’adresse de la boutique n’est pas enregistrée." },
      { status: 409 },
    );
  }

  const retour = new URL(site.url);
  retour.searchParams.set("facture", facture.number);

  const reponse = await prestataire.creerSessionPaiement({
    tenantId,
    tenantName: "",
    planCode: "",
    amountCents: facture.amount_cents,
    currency: facture.currency,
    returnUrl: retour.toString(),
    reference: facture.number,
  });

  if (reponse.statut !== "redirection" || !reponse.redirectUrl) {
    // Refus du prestataire, ou configuration incomplete : on rend la main au
    // site, qui affiche un reglement a la main. Aucun paiement n'est simule.
    return NextResponse.json(
      {
        pay_url: null,
        can_pay_online: false,
        billing_message: reponse.motif ?? situation.message,
      },
      { status: 200 },
    );
  }

  if (reponse.reference) {
    // Reference du rapprochement, ecrite avant le retour au client : sans elle,
    // la notification signerait ne retrouverait pas la facture.
    const { error: erreurEcriture } = await supabase
      .from("billing_invoices")
      .update({ provider_invoice_ref: reponse.reference })
      .eq("id", facture.id);
    if (erreurEcriture) {
      console.error("[mgs-billing] Reference de paiement non enregistrée.", erreurEcriture.message);
    }
  }

  return NextResponse.json({
    pay_url: reponse.redirectUrl,
    can_pay_online: true,
    invoice: facture.number,
    billing_message:
      "Paiement ouvert chez le prestataire. La facture ne sera marquée payée que sur " +
      "notification signée du prestataire : si vous êtes ramené ici sans confirmation, " +
      "consultez la facture plutôt que de payer deux fois.",
  });
}
