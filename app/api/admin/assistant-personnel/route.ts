import { proxyAdmin } from "@/lib/mgs-api/admin-proxy";
import { requirePlatformPermission } from "@/lib/platform-admin-auth";

export const maxDuration = 30;

/**
 * Résumé personnel du propriétaire de la plateforme.
 *
 * `mgs-vps` réserve la route au propriétaire (`ADMIN_OWNER_EMAIL`) et répond
 * 404 à tout autre administrateur. La console ne décide plus elle-même qui a
 * le droit de voir cet écran.
 */
export async function GET(request: Request) {
  const authorization = await requirePlatformPermission(request, "dashboard.view");
  if ("response" in authorization) return authorization.response;

  return proxyAdmin(request, { chemin: "/v1/admin/assistant-personnel" });
}
