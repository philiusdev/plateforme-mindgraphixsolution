import { proxyAdmin } from "@/lib/mgs-api/admin-proxy";
import { requirePlatformPermission } from "@/lib/platform-admin-auth";

/**
 * Fiche complete d'un client de la famille.
 *
 * L'agregation espaces, sites, achats, demarches et tickets est faite par
 * `mgs-vps` dans une seule reponse. La console ne fait que relayer la lecture,
 * apres la garde de permission : les statuts de l'API (404, 401, 403) sont
 * transmis tels quels par `proxyAdmin`.
 */
export async function GET(
  request: Request,
  context: { params: Promise<{ userId: string }> },
) {
  const authorization = await requirePlatformPermission(request, "clients.view");
  if ("response" in authorization) return authorization.response;

  const { userId } = await context.params;
  return proxyAdmin(request, {
    chemin: `/v1/admin/clients/${encodeURIComponent(userId)}/overview`,
  });
}
