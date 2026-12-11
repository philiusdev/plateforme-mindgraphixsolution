import { exigerReauthentification } from "@/lib/admin-step-up-http";
import { proxyAdmin } from "@/lib/mgs-api/admin-proxy";
import { requirePlatformPermission } from "@/lib/platform-admin-auth";

/**
 * Retrait d'un domaine personnalise d'un site.
 *
 * `mgs-vps` detache le domaine du projet Vercel sans toucher au DNS. La
 * console garde `sites.manage` et la confirmation par code personnel, comme
 * pour les autres operations de routage public.
 */
export const maxDuration = 60;

export async function DELETE(
  request: Request,
  { params }: { params: Promise<{ siteId: string; domaine: string }> },
) {
  const authorization = await requirePlatformPermission(request, "sites.manage");
  if ("response" in authorization) return authorization.response;

  const reauthentification = await exigerReauthentification(request, authorization.email);
  if (reauthentification) return reauthentification;

  const { siteId, domaine } = await params;
  return proxyAdmin(request, {
    chemin: `/v1/admin/sites/${encodeURIComponent(siteId)}/domaines/${encodeURIComponent(domaine)}`,
  });
}
