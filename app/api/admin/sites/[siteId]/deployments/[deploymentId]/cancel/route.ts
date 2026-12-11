import { exigerReauthentification } from "@/lib/admin-step-up-http";
import { proxyAdmin } from "@/lib/mgs-api/admin-proxy";
import { requirePlatformPermission } from "@/lib/platform-admin-auth";

/**
 * Annule un deploiement en cours d'un site (action irreversible).
 *
 * `mgs-vps` verifie que le deploiement appartient au projet du site avant
 * de demander l'annulation a Vercel. La console garde `vercel.deploy` et la
 * confirmation par code personnel ; les refus 404/409/502 viennent de l'API.
 */
export const maxDuration = 60;

export async function POST(
  request: Request,
  { params }: { params: Promise<{ siteId: string; deploymentId: string }> },
) {
  const authorization = await requirePlatformPermission(request, "vercel.deploy");
  if ("response" in authorization) return authorization.response;

  const reauthentification = await exigerReauthentification(request, authorization.email);
  if (reauthentification) return reauthentification;

  const { siteId, deploymentId } = await params;
  return proxyAdmin(request, {
    chemin: `/v1/admin/sites/${encodeURIComponent(siteId)}/deployments/${encodeURIComponent(deploymentId)}/cancel`,
  });
}
