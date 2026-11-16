import { NextResponse } from "next/server";
import { authenticateSite } from "@/lib/site-auth";
import { prestataireActif, situationFacturation } from "@/lib/billing/provider";
import { encaisserViaProvider } from "@/lib/billing/payments";

/**
 * Paiement Wave/Orange Money — ouverture de session, variante « checkout ».
 *
 * Meme regles que `/api/v1/billing/paiement` (qui reste la reference et n'est
 * pas modifie), mais le parcours d'appel est unique : toute l'ouverture passe
 * par `encaisserViaProvider()` dans `lib/billing/payments.ts`, qui appelle le
 * prestataire configure (Wave par defaut via `MGS_BILLING_PROVIDER=wave`, ou
 * Orange Money via `MGS_BILLING_PROVIDER=orange_money`) avec le montant pris
 * en base, jamais chez l'appelant.
 *
 * Difference avec `/paiement` :
 *  - Wave est appele directement (POST /v1/checkout/sessions) avec
 *    `client_reference_id` = identifiant interne de la facture ;
 *  - si le prestataire est absent ou incomplet, ou si son appel echoue, la
 *    route repond 200 avec `pay_url: null` et un message explicite : la
 *    boutique affiche un reglement a la main, aucune somme n'est debitee et
 *    aucun paiement n'est simule ;
 *  - la reponse ne dit jamais « paye » : elle dit seulement OU aller payer.
 *    La facture ne passe a « payee » que sur notification SIGNEE, traitee par
 *    `/api/v1/billing/notification`. Une redirection de navigateur, meme vers
 *    le success_url, n'est jamais une preuve.
 *
 * Regles tenues ici, identiques a la reference :
 *  - le montant vient de la base, jamais du client ;
 *  - la facture doit appartenir au tenant de la cle appelante ;
 *  - un prestataire incomplet n'est pas une panne : 200 + `pay_url: null`.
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

/** Refus explicite « reglement a la main », jamais un faux succes. */
function refusProprement(situationMessage: string) {
  return NextResponse.json(
    {
      pay_url: null,
      can_pay_online: false,
      billing_message: situationMessage,
    },
    { status: 200 },
  );
}

export async function POST(request: Request) {
  const auth = await authenticateSite(request, { autoriserFacturation: true });
  if ("error" in auth) {
    return NextResponse.json({ error: auth.error }, { status: auth.status });
  }

  const { siteId, tenantId, supabase } = auth;
  const prestataire = prestataireActif();
  const situation = situationFacturation();

  if (!prestataire.estConfigure) {
    return refusProprement(situation.message);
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
    // Pas de fuite d'information entre espaces.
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

  // Adresses de retour : la boutique elle-meme. Le retour "reussi" ramene le
  // client (qui pourrait le forger), il ne solde rien. Le retour "annule"
  // reprend le meme marqueur que les autres parcours abandonnes.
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

  const success = new URL(site.url);
  success.searchParams.set("facture", facture.number);
  const cancel = new URL(site.url);
  cancel.searchParams.set("facture", facture.number);
  cancel.searchParams.set("paiement", "annule");

  const resultat = await encaisserViaProvider(
    facture.id,
    tenantId,
    facture.amount_cents,
    facture.currency,
    { successUrl: success.toString(), cancelUrl: cancel.toString() },
  );

  if (!resultat.ok) {
    // Refus du prestataire ou configuration incomplete : on rend la main a la
    // boutique, qui affiche un reglement a la main. Aucun paiement n'est
    // simule, aucune somme n'est debitee.
    return refusProprement(resultat.erreur);
  }

  // Reference du rapprochement, ecrite avant le retour au client : sans elle,
  // la notification signee ne retrouverait pas la facture.
  const { error: erreurEcriture } = await supabase
    .from("billing_invoices")
    .update({ provider_invoice_ref: resultat.id })
    .eq("id", facture.id);
  if (erreurEcriture) {
    console.error("[mgs-billing] Reference de paiement non enregistrée.", erreurEcriture.message);
  }

  return NextResponse.json({
    pay_url: resultat.pay_url,
    can_pay_online: true,
    invoice: facture.number,
    billing_message:
      "Paiement ouvert chez le prestataire. La facture ne sera marquée payée que sur " +
      "notification signée du prestataire : si vous êtes ramené ici sans confirmation, " +
      "consultez la facture plutôt que de payer deux fois.",
  });
}
