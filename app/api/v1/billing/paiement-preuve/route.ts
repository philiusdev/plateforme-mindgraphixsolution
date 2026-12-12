import { proxySite } from "@/lib/mgs-api/site-proxy";

/**
 * Depot d'une preuve de paiement pour une facture d'agence, cote site client.
 *
 * Le chemin public ne change pas : le site continue d'appeler la console, qui
 * relaie corps et en-tetes tels quels (cle de site et secret Bearer) vers
 * `POST /api/v1/billing/preuve` chez `mgs-vps`, seul juge de
 * l'authentification du site. La preuve y est creee en attente dans la table
 * que le panneau des preuves admin lit deja ; la console ne stocke rien.
 * Tant que `mgs-vps` n'expose pas cette route, sa reponse d'absence est
 * relayee telle quelle : aucun faux succes.
 */
export async function POST(request: Request) {
  return proxySite(request, "/api/v1/billing/preuve");
}
