import { NextResponse } from "next/server";

import { proxyAdmin } from "@/lib/mgs-api/admin-proxy";
import { roleAutorisePermission } from "@/lib/permissions-administration";
import { requirePlatformPermission } from "@/lib/platform-admin-auth";

/** Derniers deploiements Vercel d'un projet. */
export async function GET(request: Request) {
  const authorization = await requirePlatformPermission(request, "development.view");
  if ("response" in authorization) return authorization.response;
  if (!roleAutorisePermission(authorization.role, "vercel.view")) {
    return NextResponse.json({ error: "Accès aux déploiements Vercel refusé." }, { status: 403 });
  }
  return proxyAdmin(request, {
    chemin: "/v1/admin/development/providers/deployments",
    search: new URL(request.url).search,
  });
}
