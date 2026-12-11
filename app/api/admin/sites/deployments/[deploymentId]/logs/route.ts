import { NextResponse } from "next/server";

import { proxyAdmin } from "@/lib/mgs-api/admin-proxy";
import { roleAutorisePermission } from "@/lib/permissions-administration";
import { requirePlatformPermission } from "@/lib/platform-admin-auth";

/**
 * Journaux de build d'un deploiement Vercel.
 *
 * `mgs-vps` verifie que le deploiement appartient bien au projet du site
 * (`site_id` en parametre) et rend `{ deployment_id, logs, limit }` que
 * consomme le tiroir des logs. La console garde `development.view` et le
 * role `vercel.view` ; les refus 400/404/409/502/503 viennent de l'API.
 */
export async function GET(
  request: Request,
  { params }: { params: Promise<{ deploymentId: string }> },
) {
  const authorization = await requirePlatformPermission(request, "development.view");
  if ("response" in authorization) return authorization.response;
  if (!roleAutorisePermission(authorization.role, "vercel.view")) {
    return NextResponse.json({ error: "Accès aux journaux Vercel refusé." }, { status: 403 });
  }

  const { deploymentId } = await params;
  return proxyAdmin(request, {
    chemin: `/v1/admin/sites/deployments/${encodeURIComponent(deploymentId)}/logs`,
    search: new URL(request.url).search,
  });
}
