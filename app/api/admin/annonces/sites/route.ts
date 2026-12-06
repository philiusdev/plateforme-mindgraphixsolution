import { proxyAdmin } from "@/lib/mgs-api/admin-proxy";
import { requirePlatformPermission } from "@/lib/platform-admin-auth";

/**
 * Sites destinataires d'une annonce.
 *
 * La recherche, la pagination et la jointure avec l'entreprise sont faites par
 * `mgs-vps`. La console ne lit plus `sites` ni `tenants`.
 */
export async function GET(request: Request) {
  const authorization = await requirePlatformPermission(request, "announcements.view");
  if ("response" in authorization) return authorization.response;

  return proxyAdmin(request, {
    chemin: "/v1/admin/announcements/sites",
    search: new URL(request.url).search,
  });
}
