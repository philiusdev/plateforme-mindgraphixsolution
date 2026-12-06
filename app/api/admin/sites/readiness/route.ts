import { proxyAdmin } from "@/lib/mgs-api/admin-proxy";
import { requirePlatformPermission } from "@/lib/platform-admin-auth";

/**
 * Diagnostic de santé des sites actifs.
 *
 * La sonde, le filtrage et la pagination vivent dans `mgs-vps` ; la console ne
 * relit plus `sites` dans Supabase.
 */
export async function GET(request: Request) {
  const authorization = await requirePlatformPermission(request, "sites.view");
  if ("response" in authorization) return authorization.response;

  return proxyAdmin(request, {
    chemin: "/v1/admin/sites/readiness",
    search: new URL(request.url).search,
  });
}
