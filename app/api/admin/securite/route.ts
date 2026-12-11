import { proxyAdmin } from "@/lib/mgs-api/admin-proxy";
import { requirePlatformPermission } from "@/lib/platform-admin-auth";

/**
 * Centre de securite.
 *
 * Les evenements d'API, les identifiants de site et l'inventaire des variables
 * vivent dans `mgs-vps`, qui applique `security.view` et `secrets.view` selon
 * le role. La console relaie la fenetre et la pagination sans lire la base.
 */
export async function GET(request: Request) {
  const authorization = await requirePlatformPermission(request, "security.view");
  if ("response" in authorization) return authorization.response;

  return proxyAdmin(request, {
    chemin: "/v1/admin/securite",
    search: new URL(request.url).search,
  });
}
