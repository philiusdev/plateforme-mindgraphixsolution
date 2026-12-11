import { NextResponse } from "next/server";

import { proxyAdmin } from "@/lib/mgs-api/admin-proxy";
import { exigerCodePersonnel } from "@/lib/admin-step-up-http";
import { roleAutorisePermission } from "@/lib/permissions-administration";
import { requirePlatformPermission } from "@/lib/platform-admin-auth";

/**
 * Edition des projets dans les dossiers locaux : relais vers le stub mgs.
 *
 * `mgs-vps` expose `/v1/admin/development/local` en refus explicite `503
 * SOURCE_INDISPONIBLE` : les dossiers locaux d'un poste ne vivent pas sur
 * le VPS. La console conserve ses gardes (GET : `development.view` +
 * `github.view` ; PUT : `development.edit` + `github.manage` + code
 * personnel), puis relaie : aucun fichier n'est lu ni ecrit et le
 * composant recoit le `503` de mgs, qu'il affiche comme edition locale
 * indisponible.
 */

const ENTETES = { "Cache-Control": "no-store, private" };
const CHEMIN = "/v1/admin/development/local";

export async function GET(request: Request) {
  const authorization = await requirePlatformPermission(request, "development.view");
  if ("response" in authorization) return authorization.response;
  if (!roleAutorisePermission(authorization.role, "github.view")) {
    return NextResponse.json({ error: "Votre rôle ne permet pas de lire le code source." }, { status: 403, headers: ENTETES });
  }
  return proxyAdmin(request, {
    chemin: CHEMIN,
    search: new URL(request.url).search,
  });
}

export async function PUT(request: Request) {
  const authorization = await requirePlatformPermission(request, "development.edit");
  if ("response" in authorization) return authorization.response;
  if (!roleAutorisePermission(authorization.role, "github.manage")) {
    return NextResponse.json({ error: "Votre rôle ne permet pas de modifier le code source." }, { status: 403, headers: ENTETES });
  }
  const codeRequis = await exigerCodePersonnel(request, authorization.email);
  if (codeRequis) return codeRequis;

  return proxyAdmin(request, { chemin: CHEMIN });
}
