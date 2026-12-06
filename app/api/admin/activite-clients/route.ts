import { proxyAdmin } from "@/lib/mgs-api/admin-proxy";
import { requirePlatformPermission } from "@/lib/platform-admin-auth";

/**
 * Activité des clients, agrégée et paginée.
 *
 * Les compteurs, slugs et montants sont produits par `mgs-vps`. La console ne
 * relit plus `customer_activity` ni les RPC d'agrégation Supabase.
 */
export async function GET(request: Request) {
  const authorization = await requirePlatformPermission(request, "analytics.view");
  if ("response" in authorization) return authorization.response;

  return proxyAdmin(request, {
    chemin: "/v1/admin/activite-clients",
    search: new URL(request.url).search,
  });
}
