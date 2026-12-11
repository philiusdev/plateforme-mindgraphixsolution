import { proxySite } from "@/lib/mgs-api/site-proxy";

/**
 * Export CSV de l'analytics du site authentifie : relaye a mgs-vps.
 *
 * GET /api/v1/analytics/export?jours=7|30|90
 *
 * mgs produit le CSV (series + par endpoint, neutralisation
 * anti-formule) borne au site de la cle fournie. La console relaie le
 * corps tel quel (CSV compris) : aucun export vide ou partiel n'est
 * fabrique ici.
 */
export async function GET(request: Request) {
  return proxySite(request, "/api/v1/analytics/export");
}
