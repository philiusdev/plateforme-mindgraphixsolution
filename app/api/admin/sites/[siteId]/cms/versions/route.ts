import { NextResponse } from "next/server";

import { exigerReauthentification } from "@/lib/admin-step-up-http";
import { proxyAdmin } from "@/lib/mgs-api/admin-proxy";
import { requirePlatformPermission } from "@/lib/platform-admin-auth";

/**
 * Historique et restauration des versions CMS d'un site client.
 *
 * La lecture suit sites.view. La restauration publie une version anterieure :
 * elle exige donc sites.manage et le code personnel comme toute publication.
 */
export const maxDuration = 60;

const SITE_ID_ECART = /^[0-9a-f-]{36}$/i;

function reponseInvalide(message: string) {
  return NextResponse.json(
    { error: message },
    { status: 400, headers: { "Cache-Control": "no-store, private" } },
  );
}

export async function GET(
  request: Request,
  context: { params: Promise<{ siteId: string }> },
) {
  const authorization = await requirePlatformPermission(request, "sites.view");
  if ("response" in authorization) return authorization.response;

  const { siteId } = await context.params;
  if (!SITE_ID_ECART.test(siteId)) return reponseInvalide("Identifiant de site invalide.");

  return proxyAdmin(request, {
    chemin: `/v1/admin/sites/${encodeURIComponent(siteId)}/cms/versions`,
  });
}

export async function POST(
  request: Request,
  context: { params: Promise<{ siteId: string }> },
) {
  const authorization = await requirePlatformPermission(request, "sites.manage");
  if ("response" in authorization) return authorization.response;

  const reauthentification = await exigerReauthentification(request, authorization.email);
  if (reauthentification) return reauthentification;

  const { siteId } = await context.params;
  if (!SITE_ID_ECART.test(siteId)) return reponseInvalide("Identifiant de site invalide.");

  const corps = await request.json().catch(() => null) as {
    revision?: unknown;
    version_id?: unknown;
  } | null;
  const revisionValide = Number.isSafeInteger(corps?.revision) && (corps?.revision as number) > 0;
  const idVersionValide = Number.isSafeInteger(corps?.version_id) && (corps?.version_id as number) > 0;
  if (!revisionValide && !idVersionValide) {
    return reponseInvalide("Indiquez une revision ou un identifiant de version valide.");
  }

  return proxyAdmin(request, {
    chemin: `/v1/admin/sites/${encodeURIComponent(siteId)}/cms/restore`,
    method: "POST",
    body: JSON.stringify({
      ...(revisionValide ? { revision: corps?.revision } : {}),
      ...(idVersionValide ? { version_id: corps?.version_id } : {}),
    }),
  });
}
