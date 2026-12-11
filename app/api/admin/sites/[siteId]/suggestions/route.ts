import { proxyAdmin } from "@/lib/mgs-api/admin-proxy";
import { requirePlatformPermission } from "@/lib/platform-admin-auth";

/**
 * Suggestions de liaison d'un site : projet Vercel et depot GitHub detectes.
 *
 * `mgs-vps` (`GET /v1/admin/sites/{siteId}/suggestions`) detecte le projet
 * par domaine/nom et le depot par nom ; `null` quand aucun candidat ou quand
 * il est ambigu. La console relaie en lecture avec `sites.manage` : la
 * suggestion ne sert qu'a proposer une liaison, que seul un `sites.manage`
 * peut enregistrer ensuite. Aucun etat n'est invente ici.
 */
export async function GET(
  request: Request,
  context: { params: Promise<{ siteId: string }> },
) {
  const authorization = await requirePlatformPermission(request, "sites.manage");
  if ("response" in authorization) return authorization.response;

  const { siteId } = await context.params;
  return proxyAdmin(request, {
    chemin: `/v1/admin/sites/${encodeURIComponent(siteId)}/suggestions`,
  });
}
