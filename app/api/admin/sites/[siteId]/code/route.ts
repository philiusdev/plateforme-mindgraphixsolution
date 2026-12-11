import { NextResponse } from "next/server";

import { roleAutorisePermission } from "@/lib/permissions-administration";
import { requirePlatformPermission } from "@/lib/platform-admin-auth";

/**
 * Editeur de code d'un site (lecture, branches/commit, publication).
 *
 * Aucun equivalent dans `mgs-vps` a ce jour : la route ne lit plus la base,
 * ne parle plus a GitHub et n'exige plus le code personnel des mutations.
 * Elle garde ses refus d'habilitation d'origine — lecture
 * `development.view` + role `github.view` ; ecriture `development.edit` +
 * roles `github.manage` et `development.edit` ; 400 si l'identifiant est
 * invalide — puis refuse explicitement en 501 `FONCTION_NON_PORTEE`, forme
 * `{ error, code }` que l'editeur affiche tel quel.
 */
export const maxDuration = 60;

const SITE_ID_ECART = /^[0-9a-f-]{36}$/i;

function reponseNonPortee(): NextResponse {
  return NextResponse.json(
    {
      error: "Cette fonction n’est pas encore portée par le service d’administration.",
      code: "FONCTION_NON_PORTEE",
    },
    { status: 501, headers: { "Cache-Control": "no-store, private" } },
  );
}

function siteInvalide(siteId: string): NextResponse | null {
  if (!SITE_ID_ECART.test(siteId)) {
    return NextResponse.json({ error: "Identifiant de site invalide." }, { status: 400 });
  }
  return null;
}

export async function GET(
  request: Request,
  context: { params: Promise<{ siteId: string }> },
) {
  const authorization = await requirePlatformPermission(request, "development.view");
  if ("response" in authorization) return authorization.response;
  if (!roleAutorisePermission(authorization.role, "github.view")) {
    return NextResponse.json({ error: "Accès au dépôt refusé." }, { status: 403 });
  }

  const invalide = siteInvalide((await context.params).siteId);
  if (invalide) return invalide;
  return reponseNonPortee();
}

export async function POST(
  request: Request,
  context: { params: Promise<{ siteId: string }> },
) {
  const authorization = await requirePlatformPermission(request, "development.edit");
  if ("response" in authorization) return authorization.response;
  if (
    !roleAutorisePermission(authorization.role, "github.manage") ||
    !roleAutorisePermission(authorization.role, "development.edit")
  ) {
    return NextResponse.json({ error: "La création de branches de développement est interdite." }, { status: 403 });
  }

  const invalide = siteInvalide((await context.params).siteId);
  if (invalide) return invalide;
  return reponseNonPortee();
}

export async function PUT(
  request: Request,
  context: { params: Promise<{ siteId: string }> },
) {
  const authorization = await requirePlatformPermission(request, "development.edit");
  if ("response" in authorization) return authorization.response;
  if (
    !roleAutorisePermission(authorization.role, "github.manage") ||
    !roleAutorisePermission(authorization.role, "development.edit")
  ) {
    return NextResponse.json({ error: "La modification de fichiers est interdite." }, { status: 403 });
  }

  const invalide = siteInvalide((await context.params).siteId);
  if (invalide) return invalide;
  return reponseNonPortee();
}
