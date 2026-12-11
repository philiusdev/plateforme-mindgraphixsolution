import { proxySite } from "@/lib/mgs-api/site-proxy";

/**
 * Alertes de monitoring du site authentifie : relaiees a mgs-vps.
 *
 * GET /v1/monitoring/alerts
 *
 * mgs derive les alertes de l'etat sonde du site (injoignable au dernier
 * sondage) et les renvoie pour la cle fournie. La console relaie tels
 * quels cle/secret, statut et corps. L'acquittement d'une alerte
 * (`PATCH .../alerts/[id]`) est relaye par sa propre route vers
 * `PATCH /v1/monitoring/alerts/:type` de mgs-vps.
 */
export async function GET(request: Request) {
  return proxySite(request, "/v1/monitoring/alerts");
}
