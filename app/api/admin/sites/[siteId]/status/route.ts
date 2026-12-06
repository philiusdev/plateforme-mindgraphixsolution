import { proxyAdmin } from "@/lib/mgs-api/admin-proxy";
import { requirePlatformPermission } from "@/lib/platform-admin-auth";

/**
 * État de déploiement d'un site.
 *
 * `mgs-vps` lit la base et ne prétend pas interroger Vercel tant que les
 * jetons fournisseurs ne sont pas portés : `vercel_configured` vaut `false`
 * et `source` vaut `"base"`. Aucun état n'est inventé.
 */
export async function GET(
  request: Request,
  context: { params: Promise<{ siteId: string }> },
) {
  const authorization = await requirePlatformPermission(request, "sites.view");
  if ("response" in authorization) return authorization.response;

  const { siteId } = await context.params;
  return proxyAdmin(request, {
    chemin: `/v1/admin/sites/${encodeURIComponent(siteId)}/status`,
  });
}
