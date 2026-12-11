import { proxyAdmin } from "@/lib/mgs-api/admin-proxy";
import { requirePlatformPermission } from "@/lib/platform-admin-auth";

/**
 * Liste des comptes clients de la famille.
 *
 * La recherche, la pagination et l'agregation espaces, sites et achats sont
 * faites par `mgs-vps` (`GET /v1/admin/clients?recherche=&page=&taille=`).
 * La console ne joint aucune table : elle verifie la permission `clients.view`,
 * puis relaie la query string telle quelle, comme pour les membres.
 */
export async function GET(request: Request) {
  const authorization = await requirePlatformPermission(request, "clients.view");
  if ("response" in authorization) return authorization.response;

  return proxyAdmin(request, {
    chemin: "/v1/admin/clients",
    search: new URL(request.url).search,
  });
}
