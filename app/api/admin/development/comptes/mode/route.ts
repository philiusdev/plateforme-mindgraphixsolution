import { proxyAdmin } from "@/lib/mgs-api/admin-proxy";
import { requirePlatformPermission } from "@/lib/platform-admin-auth";

/** Mode de publication : comptes individuels ou compte unique de la plateforme. */
export async function PUT(request: Request) {
  const authorization = await requirePlatformPermission(request, "platform_admins.manage");
  if ("response" in authorization) return authorization.response;
  return proxyAdmin(request, { chemin: "/v1/admin/development/comptes/mode" });
}
