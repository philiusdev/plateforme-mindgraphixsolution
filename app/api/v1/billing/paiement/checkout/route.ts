import { proxySite } from "@/lib/mgs-api/site-proxy";

/**
 * Paiement mobile money — variante « checkout ».
 *
 * `mgs-vps` porte desormais la seule reponse de facturation en ligne : aucun
 * prestataire n'est branche, la route repond `pay_url: null` et
 * `can_pay_online: false`, jamais un faux encaissement. La console relaie la
 * requete et ne lit plus `billing_invoices` ni `sites` dans Supabase.
 *
 * Le contrat de refus reste celui de `/api/v1/billing/paiement` : une ancienne
 * boutique qui appelle encore cette variante recoit le meme message
 * d'encaissement manuel, sans qu'aucune somme ne soit debitee ni simulee.
 */
export async function POST(request: Request) {
  return proxySite(request, "/api/v1/billing/paiement");
}
