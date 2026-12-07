import { proxySite } from "@/lib/mgs-api/site-proxy";

/**
 * Ouverture d'un paiement mobile money.
 *
 * Aucun prestataire n'est branche : `mgs-vps` repond explicitement
 * `pay_url: null` et `can_pay_online: false`, jamais un faux encaissement.
 */
export async function POST(request: Request) {
  return proxySite(request, "/api/v1/billing/paiement");
}
