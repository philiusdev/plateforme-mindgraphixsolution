import { proxySite } from "@/lib/mgs-api/site-proxy";

/**
 * Analytics du site authentifie : relaiees a mgs-vps.
 *
 * GET /api/v1/analytics?jours=7|30|90
 *
 * mgs agrege le journal de requetes du site de la cle fournie (series
 * journalieres, par endpoint, totaux). La console relaie tels quels
 * cle/secret, statut et corps.
 */
export async function GET(request: Request) {
  return proxySite(request, "/api/v1/analytics");
}
