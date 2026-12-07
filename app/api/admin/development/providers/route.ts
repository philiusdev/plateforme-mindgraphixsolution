import { NextResponse } from "next/server";

import { proxyAdmin } from "@/lib/mgs-api/admin-proxy";
import { roleAutorisePermission } from "@/lib/permissions-administration";
import { requirePlatformPermission } from "@/lib/platform-admin-auth";

/** Inventaire des depots GitHub et projets Vercel. */
export async function GET(request: Request) {
  const authorization = await requirePlatformPermission(request, "development.view");
  if ("response" in authorization) return authorization.response;
  if (
    new URL(request.url).searchParams.get("inclure_non_lies") === "true" &&
    (
      !roleAutorisePermission(authorization.role, "development.edit") ||
      !roleAutorisePermission(authorization.role, "github.manage")
    )
  ) {
    return NextResponse.json({ error: "Votre rôle ne permet pas de choisir un dépôt à rattacher." }, { status: 403 });
  }
  return proxyAdmin(request, {
    chemin: "/v1/admin/development/providers",
    search: new URL(request.url).search,
  });
}
