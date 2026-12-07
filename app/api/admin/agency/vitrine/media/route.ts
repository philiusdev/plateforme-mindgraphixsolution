import { proxyAdmin } from "@/lib/mgs-api/admin-proxy";
import { requirePlatformPermission } from "@/lib/platform-admin-auth";

/**
 * Téléversement d'une image de la vitrine.
 *
 * Le corps multipart est relayé octet par octet : `mgs-vps` valide la taille,
 * la signature du fichier et écrit dans son stockage S3. La console ne touche
 * plus au bucket Supabase de la vitrine.
 */
export async function POST(request: Request) {
  const authorization = await requirePlatformPermission(request, "agency.manage");
  if ("response" in authorization) return authorization.response;

  return proxyAdmin(request, {
    chemin: "/v1/admin/agency/vitrine/media",
    binaire: true,
  });
}
