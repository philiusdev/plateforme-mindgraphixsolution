import { NextResponse } from "next/server";

import { exigerReauthentification } from "@/lib/admin-step-up-http";
import { proxyAdmin } from "@/lib/mgs-api/admin-proxy";
import { roleAutorisePermission } from "@/lib/permissions-administration";
import { requirePlatformPermission } from "@/lib/platform-admin-auth";

/**
 * Lecture et ecriture collaborative d'un fichier GitHub.
 *
 * Les gardes metier (code personnel, chemins sensibles, masquage des secrets,
 * branches `mgs/collaboration/…`) sont appliquees par `mgs-vps` : la console
 * verifie la session et le role, puis relaie la requete et la reponse.
 */

const CHEMIN = "/v1/admin/development/comptes/fichiers";
const ENTETES = { "cache-control": "no-store, private" };

export async function GET(request: Request) {
  const authorization = await requirePlatformPermission(request, "development.view");
  if ("response" in authorization) return authorization.response;
  if (!roleAutorisePermission(authorization.role, "github.view")) {
    return NextResponse.json({ error: "Accès aux dépôts GitHub refusé." }, { status: 403, headers: ENTETES });
  }
  return proxyAdmin(request, {
    chemin: CHEMIN,
    search: new URL(request.url).search,
  });
}

async function relayerEcriture(request: Request) {
  const authorization = await requirePlatformPermission(request, "development.edit");
  if ("response" in authorization) return authorization.response;
  if (!roleAutorisePermission(authorization.role, "github.manage")) {
    return NextResponse.json({ error: "Votre rôle ne permet pas de modifier ces dépôts." }, { status: 403, headers: ENTETES });
  }
  const reauthentification = await exigerReauthentification(request, authorization.email);
  if (reauthentification) return reauthentification;
  return proxyAdmin(request, { chemin: CHEMIN });
}

export async function PUT(request: Request) {
  return relayerEcriture(request);
}

export async function POST(request: Request) {
  return relayerEcriture(request);
}
