import { proxyAdmin } from "@/lib/mgs-api/admin-proxy";
import { requirePlatformPermission } from "@/lib/platform-admin-auth";

/**
 * Espaces clients proposés au transfert d'une demande.
 *
 * La recherche, la pagination et le journal vivent dans `mgs-vps` ; la console
 * ne lit plus `tenants` pour peupler ce sélecteur.
 */
export async function GET(request: Request) {
  const authorization = await requirePlatformPermission(request, "agency.view");
  if ("response" in authorization) return authorization.response;

  return proxyAdmin(request, {
    chemin: "/v1/admin/agency/espaces",
    search: new URL(request.url).search,
  });
}
