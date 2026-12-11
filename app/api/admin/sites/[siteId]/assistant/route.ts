import { NextResponse } from "next/server";

import { roleAutorisePermission } from "@/lib/permissions-administration";
import { requirePlatformPermission } from "@/lib/platform-admin-auth";

/**
 * Assistant de code multi-etapes de l'editeur.
 *
 * Aucun equivalent dans `mgs-vps` a ce jour : la route ne lit plus la base,
 * ne recupere plus le depot et n'appelle plus les fournisseurs IA. Elle
 * garde ses refus d'habilitation (`development.edit` + role `github.manage`,
 * 400 si l'identifiant est invalide) puis refuse explicitement en 501
 * `FONCTION_NON_PORTEE`, forme `{ error, code }` que l'editeur affiche tel
 * quel. Le GET ne renvoie donc plus la liste des fournisseurs.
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
  return reponseNonPortee();
}

export async function POST(
  request: Request,
  context: { params: Promise<{ siteId: string }> },
) {
  const refus = await autoriser(request, context);
  if (refus) return refus;
  return reponseNonPortee();
}
