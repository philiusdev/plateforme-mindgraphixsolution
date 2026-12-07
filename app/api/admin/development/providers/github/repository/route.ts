import { NextResponse } from "next/server";

import { proxyAdmin } from "@/lib/mgs-api/admin-proxy";
import { roleAutorisePermission } from "@/lib/permissions-administration";
import { requirePlatformPermission } from "@/lib/platform-admin-auth";

/** Fiche, branches, pull requests, issues et commits d'un depot GitHub. */
export async function GET(request: Request) {
  const authorization = await requirePlatformPermission(request, "development.view");
  if ("response" in authorization) return authorization.response;
  if (!roleAutorisePermission(authorization.role, "github.view")) {
    return NextResponse.json({ error: "Accès aux dépôts GitHub refusé." }, { status: 403 });
  }
  return proxyAdmin(request, {
    chemin: "/v1/admin/development/providers/github/repository",
    search: new URL(request.url).search,
  });
}
