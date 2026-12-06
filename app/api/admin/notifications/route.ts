import { proxyAdmin } from "@/lib/mgs-api/admin-proxy";
import { requirePlatformPermission } from "@/lib/platform-admin-auth";

/**
 * Centre de notifications de la console.
 *
 * Les alertes, les préférences et l'état de lecture sont lus et écrits par
 * `mgs-vps`. La console ne joint plus `admin_notification_preferences` ni
 * `admin_notification_state`.
 */
export async function GET(request: Request) {
  const authorization = await requirePlatformPermission(request, "dashboard.view");
  if ("response" in authorization) return authorization.response;

  return proxyAdmin(request, { chemin: "/v1/admin/notifications" });
}

export async function PATCH(request: Request) {
  const authorization = await requirePlatformPermission(request, "dashboard.view");
  if ("response" in authorization) return authorization.response;

  return proxyAdmin(request, { chemin: "/v1/admin/notifications" });
}
