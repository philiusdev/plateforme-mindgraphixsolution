import { proxyAdmin } from "@/lib/mgs-api/admin-proxy";
import { requirePlatformPermission } from "@/lib/platform-admin-auth";

/**
 * Revocation d'une session de la console.
 *
 * `mgs-vps` applique `security.view`, refuse la session actuelle (409) et
 * repond 404 quand la session n'existe plus. La console garde la meme garde
 * avant le relais ; les refus du serveur sont rendus tels quels a l'ecran.
 */
export async function DELETE(
  request: Request,
  { params }: { params: Promise<{ id: string }> },
) {
  const authorization = await requirePlatformPermission(request, "security.view");
  if ("response" in authorization) return authorization.response;

  const { id } = await params;
  return proxyAdmin(request, {
    chemin: `/v1/admin/securite/sessions/${encodeURIComponent(id)}`,
  });
}
