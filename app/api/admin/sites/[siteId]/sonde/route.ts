import { proxyAdmin } from "@/lib/mgs-api/admin-proxy";
import { requirePlatformPermission } from "@/lib/platform-admin-auth";

/**
 * Sonde immediate de joignabilite d'un site.
 *
 * `mgs-vps` sonde le site sur-le-champ, persiste `reachable`/`probed_at` et
 * rend `{ site_id, joignable, reachable, probed_at }` ; 400 sans adresse,
 * 409 pour un site archive. La sonde est une lecture active : la garde est
 * `sites.view`, comme la route status voisine — aucun code personnel, aucune
 * modification d'adresse relayee ici.
 */
export async function POST(
  request: Request,
  context: { params: Promise<{ siteId: string }> },
) {
  const authorization = await requirePlatformPermission(request, "sites.view");
  if ("response" in authorization) return authorization.response;

  const { siteId } = await context.params;
  return proxyAdmin(request, {
    chemin: `/v1/admin/sites/${encodeURIComponent(siteId)}/sonde`,
    method: "POST",
  });
}
