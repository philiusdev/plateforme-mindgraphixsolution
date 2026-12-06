import { proxyAdmin } from "@/lib/mgs-api/admin-proxy";
import { requirePlatformPermission } from "@/lib/platform-admin-auth";

export const maxDuration = 15;

/**
 * Dernier état de l'opération de cycle de vie d'un site.
 *
 * La lecture est faite par `mgs-vps`, seule source de vérité : la console ne
 * conserve plus de copie Supabase de `site_operations`.
 */
export async function GET(request: Request) {
  const authorization = await requirePlatformPermission(request, "sites.view");
  if ("response" in authorization) return authorization.response;

  return proxyAdmin(request, {
    chemin: "/v1/admin/sites/operations",
    search: new URL(request.url).search,
  });
}
