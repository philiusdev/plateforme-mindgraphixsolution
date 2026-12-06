import { proxyAdmin } from "@/lib/mgs-api/admin-proxy";
import { requirePlatformPermission } from "@/lib/platform-admin-auth";

/**
 * Fiche complète d'un site.
 *
 * Le regroupement site, entreprise, factures, tickets et identifiants est fait
 * par `mgs-vps` dans une seule réponse. La console ne joint plus les tables
 * Supabase elle-même.
 */
export async function GET(
  request: Request,
  context: { params: Promise<{ siteId: string }> },
) {
  const authorization = await requirePlatformPermission(request, "sites.view");
  if ("response" in authorization) return authorization.response;

  const { siteId } = await context.params;
  return proxyAdmin(request, {
    chemin: `/v1/admin/sites/${encodeURIComponent(siteId)}/overview`,
  });
}
