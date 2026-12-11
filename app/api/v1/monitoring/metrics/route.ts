import { proxySite } from "@/lib/mgs-api/site-proxy";

/**
 * Metriques du site authentifie : relaiees a mgs-vps.
 *
 * GET /api/v1/monitoring/metrics
 *
 * mgs expose les compteurs de la derniere heure pour le site de la cle
 * fournie (requetes, erreurs, par endpoint, depuis son journal de
 * requetes). La console relaie tels quels cle/secret, statut et corps :
 * aucun compteur n'est fabrique ici, et un echec mgs reste un echec
 * lisible par l'appelant.
 */
export async function GET(request: Request) {
  return proxySite(request, "/api/v1/monitoring/metrics");
}
