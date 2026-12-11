import { exigerReauthentification } from "@/lib/admin-step-up-http";
import { proxyAdmin } from "@/lib/mgs-api/admin-proxy";
import { requirePlatformPermission } from "@/lib/platform-admin-auth";

/**
 * Retablir la production sur un deploiement existant d'un site.
 *
 * `mgs-vps` verifie que le deploiement appartient au projet du site, est une
 * READY de production, puis repinte les alias sans rebuild. La console garde
 * `production.deploy` et la confirmation par code personnel ; les refus
 * 404/409/410 viennent de l'API.
 */
export const maxDuration = 60;

export async function POST(
  request: Request,
  { params }: { params: Promise<{ siteId: string; deploymentId: string }> },
) {
  const authorization = await requirePlatformPermission(request, "production.deploy");
  if ("response" in authorization) return authorization.response;

  const reauthentification = await exigerReauthentification(request, authorization.email);
  if (reauthentification) return reauthentification;

  const { siteId, deploymentId } = await params;
  return proxyAdmin(request, {
    chemin: `/v1/admin/sites/${encodeURIComponent(siteId)}/deployments/${encodeURIComponent(deploymentId)}/promote`,
  });
}
