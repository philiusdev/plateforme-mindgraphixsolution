import { proxyAdmin } from "@/lib/mgs-api/admin-proxy";
import { requirePlatformPermission } from "@/lib/platform-admin-auth";

/**
 * Membres d'un espace client.
 *
 * La lecture, la recherche, la pagination et le journal d'accès aux données
 * personnelles sont faits par `mgs-vps`. La console ne joint plus
 * `tenant_memberships`.
 */
export async function GET(request: Request) {
  const authorization = await requirePlatformPermission(request, "clients.view");
  if ("response" in authorization) return authorization.response;

  return proxyAdmin(request, {
    chemin: "/v1/admin/membres",
    search: new URL(request.url).search,
  });
}
