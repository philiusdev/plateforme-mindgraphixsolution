import { proxyAdmin } from "@/lib/mgs-api/admin-proxy";
import { requirePlatformPermission } from "@/lib/platform-admin-auth";

/**
 * États de suivi des dossiers.
 *
 * La lecture, l'écriture et le journal vivent dans `mgs-vps`. La console ne
 * joint plus `admin_dossier_suivi` dans Supabase.
 */
export async function GET(request: Request) {
  const authorization = await requirePlatformPermission(request, "dossier_tracking.view");
  if ("response" in authorization) return authorization.response;

  return proxyAdmin(request, {
    chemin: "/v1/admin/suivi",
    search: new URL(request.url).search,
  });
}

export async function PUT(request: Request) {
  const authorization = await requirePlatformPermission(request, "dossier_tracking.manage");
  if ("response" in authorization) return authorization.response;

  return proxyAdmin(request, { chemin: "/v1/admin/suivi" });
}
