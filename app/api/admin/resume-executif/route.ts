import { proxyAdmin } from "@/lib/mgs-api/admin-proxy";
import { requirePlatformPermission } from "@/lib/platform-admin-auth";

export const maxDuration = 30;

/**
 * Présence agrégée de la plateforme.
 *
 * Les six indicateurs sont calculés par `mgs-vps` dans la base ; aucune donnée
 * nominale ne sort. La console ne lit plus `customer_activity` ni `sites`.
 * Seul le parametre `tenant` (trimme, borne a 100 caracteres) est relaie,
 * apres la garde ; tout autre parametre de la requete est ignore.
 */
export async function GET(request: Request) {
  const authorization = await requirePlatformPermission(request, "dashboard.view");
  if ("response" in authorization) return authorization.response;

  const tenant = new URL(request.url).searchParams.get("tenant")?.trim() ?? "";
  return proxyAdmin(request, {
    chemin: "/v1/admin/resume-executif",
    search: tenant && tenant.length <= 100 ? `?tenant=${encodeURIComponent(tenant)}` : "",
  });
}
