import { proxySite } from "@/lib/mgs-api/site-proxy";

/**
 * Alertes de monitoring du site authentifie : relaiees a mgs-vps.
 *
 * GET /api/v1/monitoring/alerts
 *
 * mgs derive les alertes de l'etat sonde du site (injoignable au dernier
 * sondage) et les renvoie pour la cle fournie. La console relaie tels
 * quels cle/secret, statut et corps. La resolution d'une alerte
 * (`PATCH .../alerts/[id]`) n'a pas d'equivalent mgs et reste un refus
 * explicite dans sa propre route.
 */
export async function GET(request: Request) {
  return proxySite(request, "/api/v1/monitoring/alerts");
}
