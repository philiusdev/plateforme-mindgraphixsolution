import { exigerReauthentification } from "@/lib/admin-step-up-http";
import { proxyAdmin } from "@/lib/mgs-api/admin-proxy";
import { requirePlatformPermission } from "@/lib/platform-admin-auth";

/**
 * Redeploiement de production d'un site client.
 *
 * `mgs-vps` reconstruit le dernier deploiement de production READY du
 * projet Vercel du site et rend `{ deployment, redeployed_from }` (201).
 * La console garde `vercel.deploy` et la confirmation par code personnel ;
 * les refus 404/409/502/503 viennent de l'API.
 */
export const maxDuration = 60;

export async function POST(
  request: Request,
  { params }: { params: Promise<{ siteId: string }> },
) {
  const authorization = await requirePlatformPermission(request, "vercel.deploy");
  if ("response" in authorization) return authorization.response;

  const reauthentification = await exigerReauthentification(request, authorization.email);
  if (reauthentification) return reauthentification;

  const { siteId } = await params;
  return proxyAdmin(request, {
    chemin: `/v1/admin/sites/${encodeURIComponent(siteId)}/redeploy`,
  });
}
