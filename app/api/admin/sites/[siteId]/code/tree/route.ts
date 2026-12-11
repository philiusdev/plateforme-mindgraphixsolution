import { NextResponse } from "next/server";

import { proxyAdmin } from "@/lib/mgs-api/admin-proxy";
import { roleAutorisePermission } from "@/lib/permissions-administration";
import { requirePlatformPermission } from "@/lib/platform-admin-auth";

/**
 * Arborescence du depot d'un site (`GET /v1/admin/sites/:siteId/code/tree`).
 *
 * Relais fin vers `mgs-vps`, qui rend `{ ref, depot, tronque, entrees }`.
 * La garde est celle que la fiche utilise deja pour l'editeur en lecture :
 * permission `development.view` et role `github.view`.
 */
export const maxDuration = 60;

const SITE_ID_ECART = /^[0-9a-f-]{36}$/i;

export async function GET(
  request: Request,
  context: { params: Promise<{ siteId: string }> },
) {
  const authorization = await requirePlatformPermission(request, "development.view");
  if ("response" in authorization) return authorization.response;
  if (!roleAutorisePermission(authorization.role, "github.view")) {
    return NextResponse.json({ error: "Accès au dépôt refusé." }, { status: 403 });
  }

  const { siteId } = await context.params;
  if (!SITE_ID_ECART.test(siteId)) {
    return NextResponse.json({ error: "Identifiant de site invalide." }, { status: 400 });
  }

  const ref = new URL(request.url).searchParams.get("ref");
  return proxyAdmin(request, {
    chemin: `/v1/admin/sites/${encodeURIComponent(siteId)}/code/tree`,
    search: ref ? `?ref=${encodeURIComponent(ref)}` : "",
  });
}
