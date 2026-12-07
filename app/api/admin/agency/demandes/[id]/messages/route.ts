import { proxyAdmin } from "@/lib/mgs-api/admin-proxy";
import { requirePlatformPermission } from "@/lib/platform-admin-auth";

/**
 * Messages d'une demande d'agence.
 *
 * La lecture marque les messages client comme lus et laisse une trace d'accès
 * aux données personnelles ; l'envoi crée le message et l'événement dans la
 * même transaction. Les deux vivent dans `mgs-vps`.
 */
export async function GET(
  request: Request,
  context: { params: Promise<{ id: string }> },
) {
  const authorization = await requirePlatformPermission(request, "agency.view");
  if ("response" in authorization) return authorization.response;

  const { id } = await context.params;
  return proxyAdmin(request, {
    chemin: `/v1/admin/agency/requests/${encodeURIComponent(id)}/messages`,
  });
}

export async function POST(
  request: Request,
  context: { params: Promise<{ id: string }> },
) {
  const authorization = await requirePlatformPermission(request, "agency.manage");
  if ("response" in authorization) return authorization.response;

  const { id } = await context.params;
  return proxyAdmin(request, {
    chemin: `/v1/admin/agency/requests/${encodeURIComponent(id)}/messages`,
  });
}
