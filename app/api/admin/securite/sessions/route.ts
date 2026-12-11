import { proxyAdmin } from "@/lib/mgs-api/admin-proxy";
import { requirePlatformPermission } from "@/lib/platform-admin-auth";

/**
 * Sessions de la console.
 *
 * La liste des sessions ouvertes et leur expiration vivent dans `mgs-vps`,
 * qui applique `security.view`. La console relaie sans lire la base : aucun
 * jeton de session n'est renvoye au navigateur par ce relais.
 */
export async function GET(request: Request) {
  const authorization = await requirePlatformPermission(request, "security.view");
  if ("response" in authorization) return authorization.response;

  return proxyAdmin(request, {
    chemin: "/v1/admin/securite/sessions",
    search: new URL(request.url).search,
  });
}
