import { NextResponse } from "next/server";

import { proxyAdmin } from "@/lib/mgs-api/admin-proxy";
import { roleAutorisePermission } from "@/lib/permissions-administration";
import { requirePlatformPermission } from "@/lib/platform-admin-auth";

/** Logs de build d'un deploiement Vercel. */
export async function GET(
  request: Request,
  context: { params: Promise<{ deploymentId: string }> },
) {
  const authorization = await requirePlatformPermission(request, "development.view");
  if ("response" in authorization) return authorization.response;
  if (!roleAutorisePermission(authorization.role, "vercel.view")) {
    return NextResponse.json({ error: "Accès aux logs Vercel refusé." }, { status: 403 });
  }
  const { deploymentId } = await context.params;
  return proxyAdmin(request, {
    chemin: `/v1/admin/development/providers/deployments/${encodeURIComponent(deploymentId)}/logs`,
    search: new URL(request.url).search,
  });
}
