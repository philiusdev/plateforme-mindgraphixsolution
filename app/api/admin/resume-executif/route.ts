import { proxyAdmin } from "@/lib/mgs-api/admin-proxy";
import { requirePlatformPermission } from "@/lib/platform-admin-auth";

export const maxDuration = 30;

/**
 * Présence agrégée de la plateforme.
 *
 * Les six indicateurs sont calculés par `mgs-vps` dans la base ; aucune donnée
 * nominale ne sort. La console ne lit plus `customer_activity` ni `sites`.
 */
export async function GET(request: Request) {
  const authorization = await requirePlatformPermission(request, "dashboard.view");
  if ("response" in authorization) return authorization.response;

  return proxyAdmin(request, { chemin: "/v1/admin/resume-executif" });
}
