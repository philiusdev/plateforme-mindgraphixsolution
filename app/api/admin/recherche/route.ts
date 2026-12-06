import { proxyAdmin } from "@/lib/mgs-api/admin-proxy";
import { requirePlatformPermission } from "@/lib/platform-admin-auth";

/**
 * Recherche globale.
 *
 * `mgs-vps` filtre chaque famille par permission, borne les résultats et
 * n'expose que les champs prévus. La console ne balaie plus les tables
 * Supabase ni les RPC de recherche.
 */
export async function GET(request: Request) {
  const authorization = await requirePlatformPermission(request, "global_search.view");
  if ("response" in authorization) return authorization.response;

  return proxyAdmin(request, {
    chemin: "/v1/admin/recherche",
    search: new URL(request.url).search,
  });
}
