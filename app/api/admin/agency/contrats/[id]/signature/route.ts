import { proxyAdmin } from "@/lib/mgs-api/admin-proxy";
import { requirePlatformPermission } from "@/lib/platform-admin-auth";

/**
 * Lecture privee de la signature d'un contrat, sans exposer de lien public.
 * `mgs-vps` reste responsable de la session, de l'autorisation et de l'audit.
 */
export async function GET(
  request: Request,
  context: { params: Promise<{ id: string }> },
) {
  const authorization = await requirePlatformPermission(request, "agency.view");
  if ("response" in authorization) return authorization.response;

  const { id } = await context.params;
  return proxyAdmin(request, {
    chemin: `/v1/admin/agency/contrats/${encodeURIComponent(id)}/signature`,
  });
}
