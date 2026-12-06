import { proxyAdmin } from "@/lib/mgs-api/admin-proxy";
import { requirePlatformPermission } from "@/lib/platform-admin-auth";

/**
 * Décision sur une proposition de correction.
 *
 * Le contrôle `platform_admins.manage`, la lecture de l'état précédent et le
 * journal sont faits par `mgs-vps`.
 */
export async function PATCH(
  request: Request,
  context: { params: Promise<{ id: string }> },
) {
  const authorization = await requirePlatformPermission(request, "platform_admins.manage");
  if ("response" in authorization) return authorization.response;

  const { id } = await context.params;
  return proxyAdmin(request, {
    chemin: `/v1/admin/propositions/${encodeURIComponent(id)}`,
  });
}
