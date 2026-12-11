import { NextResponse } from "next/server";

import { proxyAdmin } from "@/lib/mgs-api/admin-proxy";
import { roleAutorisePermission } from "@/lib/permissions-administration";
import { requirePlatformPermission } from "@/lib/platform-admin-auth";

/**
 * Assistant de code multi-etapes de l'editeur.
 *
 * Relais fin vers `mgs-vps` (`GET` et `POST /v1/admin/sites/:siteId/assistant`) :
 * la console garde ses refus d'habilitation (`development.edit` + role
 * `github.manage`, 400 si l'identifiant est invalide) puis relaie la
 * requete telle quelle. Corps et statuts du service (400 de validation,
 * 502, 503) sont relayes tels quels a l'editeur.
 */
export const maxDuration = 60;

const SITE_ID_ECART = /^[0-9a-f-]{36}$/i;

async function autoriser(
  request: Request,
  context: { params: Promise<{ siteId: string }> },
): Promise<NextResponse | null> {
  const authorization = await requirePlatformPermission(request, "development.edit");
  if ("response" in authorization) return authorization.response;
  if (!roleAutorisePermission(authorization.role, "github.manage")) {
    return NextResponse.json({ error: "Droits insuffisants pour utiliser l’assistant de code." }, { status: 403 });
  }
  const { siteId } = await context.params;
  if (!SITE_ID_ECART.test(siteId)) {
    return NextResponse.json({ error: "Identifiant de site invalide." }, { status: 400 });
  }
  return null;
}

export async function GET(
  request: Request,
  context: { params: Promise<{ siteId: string }> },
) {
  const refus = await autoriser(request, context);
  if (refus) return refus;
  const { siteId } = await context.params;
  return proxyAdmin(request, {
    chemin: `/v1/admin/sites/${encodeURIComponent(siteId)}/assistant`,
  });
}

export async function POST(
  request: Request,
  context: { params: Promise<{ siteId: string }> },
) {
  const refus = await autoriser(request, context);
  if (refus) return refus;
  const { siteId } = await context.params;
  return proxyAdmin(request, {
    chemin: `/v1/admin/sites/${encodeURIComponent(siteId)}/assistant`,
  });
}
