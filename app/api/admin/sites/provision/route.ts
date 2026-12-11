import { NextResponse } from "next/server";

import { exigerReauthentification } from "@/lib/admin-step-up-http";
import { proxyAdmin } from "@/lib/mgs-api/admin-proxy";
import { roleAutorisePermission } from "@/lib/permissions-administration";
import { requirePlatformPermission } from "@/lib/platform-admin-auth";

/**
 * Catalogue et provisionnement d'un site client.
 *
 * Le catalogue, la creation du client, du depot GitHub et du projet Vercel
 * vivent desormais dans `mgs-vps`. La console garde ses permissions, sa
 * confirmation par code personnel et relaie le corps tel quel : la validation
 * et les codes 400/409/503 sont ceux de l'API, pas une seconde copie locale.
 *
 * `existing_github_repository` reste soumis a `github.manage` dans la console,
 * comme avant : le role qui provisionne ne doit pas rattacher un depot
 * existant sans cette permission.
 */
const CHEMIN = "/v1/admin/sites/provision";

function demandeDepotExistant(corps: string): boolean {
  if (!corps) return false;
  try {
    const valeur = JSON.parse(corps) as { existing_github_repository?: unknown };
    return typeof valeur?.existing_github_repository === "string" &&
      valeur.existing_github_repository.trim().length > 0;
  } catch {
    // Un corps illisible part vers l'API : c'est elle qui rend le 400.
    return false;
  }
}

export async function GET(request: Request) {
  const authorization = await requirePlatformPermission(request, "sites.view");
  if ("response" in authorization) return authorization.response;

  return proxyAdmin(request, {
    chemin: CHEMIN,
    search: new URL(request.url).search,
  });
}

export async function POST(request: Request) {
  const authorization = await requirePlatformPermission(request, "sites.provision");
  if ("response" in authorization) return authorization.response;
  if (!roleAutorisePermission(authorization.role, "secrets.manage")) {
    return NextResponse.json(
      { error: "Droits insuffisants pour gérer les secrets.", code: "ACCES_REFUSE" },
      { status: 403 },
    );
  }

  const reauthentification = await exigerReauthentification(request, authorization.email);
  if (reauthentification) return reauthentification;

  const corps = await request.text();
  if (demandeDepotExistant(corps) && !roleAutorisePermission(authorization.role, "github.manage")) {
    return NextResponse.json(
      { error: "Votre rôle ne permet pas de rattacher un dépôt GitHub." },
      { status: 403 },
    );
  }

  return proxyAdmin(request, { chemin: CHEMIN, body: corps });
}
