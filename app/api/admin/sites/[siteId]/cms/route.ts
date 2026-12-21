import { NextResponse } from "next/server";

import { exigerReauthentification } from "@/lib/admin-step-up-http";
import { proxyAdmin } from "@/lib/mgs-api/admin-proxy";
import { requirePlatformPermission } from "@/lib/platform-admin-auth";

/**
 * Relais prive du brouillon et du contenu publie d'un site client.
 *
 * La lecture suit `sites.view`; toute ecriture suit `sites.manage` et le
 * code personnel. Le service MGS reste l'unique autorite des capacites et du
 * contenu, sans exposer de credential de site au navigateur.
 */
export const maxDuration = 30;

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
    chemin: `/v1/admin/sites/${encodeURIComponent(siteId)}/cms`,
  });
}

export async function PATCH(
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
    content?: unknown;
    schema_version?: unknown;
  } | null;
  if (
    !corps ||
    typeof corps.content !== "object" ||
    corps.content === null ||
    Array.isArray(corps.content) ||
    !Number.isSafeInteger(corps.schema_version) ||
    (corps.schema_version as number) < 1 ||
    (corps.schema_version as number) > 100
  ) {
    return reponseInvalide("Le contenu et la version du schema sont invalides.");
  }

  return proxyAdmin(request, {
    chemin: `/v1/admin/sites/${encodeURIComponent(siteId)}/cms/draft`,
    method: "PATCH",
    body: JSON.stringify({
      content: corps.content,
      schema_version: corps.schema_version,
    }),
  });
}
