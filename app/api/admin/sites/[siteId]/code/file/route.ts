import { NextResponse } from "next/server";

import { exigerReauthentification } from "@/lib/admin-step-up-http";
import { proxyAdmin } from "@/lib/mgs-api/admin-proxy";
import { roleAutorisePermission } from "@/lib/permissions-administration";
import { requirePlatformPermission } from "@/lib/platform-admin-auth";

/**
 * Fichier du depot d'un site : lecture et enregistrement.
 *
 * Lecture (`GET /v1/admin/sites/:siteId/code/file?path=&ref=`) : meme garde
 * que l'arborescence — `development.view` + role `github.view`. Le 409
 * binaire/trop gros vient de l'API et est relaie tel quel.
 *
 * Ecriture (`PUT` meme chemin, corps `{ path, content, message, ref? }`) :
 * garde historique de la route code — permission `development.edit` et
 * roles `github.manage` + `development.edit` — plus la confirmation par
 * code personnel (`exigerReauthentification`, rejeu cote navigateur par
 * `fetchAvecReauthentification`). Le contenu n'est jamais journalise ici :
 * le corps passe au relais sans etre lu par la console. La reponse 201
 * `{ pr_number, pr_url, branche, path }` vient de l'API : branche dediee
 * et pull request, jamais de commit direct en production.
 */
export const maxDuration = 60;

const SITE_ID_ECART = /^[0-9a-f-]{36}$/i;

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

  const { siteId } = await context.params;
  const invalide = siteInvalide(siteId);
  if (invalide) return invalide;

  const search = new URL(request.url).searchParams;
  const path = search.get("path");
  if (!path) {
    return NextResponse.json({ error: "Chemin de fichier requis." }, { status: 400 });
  }
  const ref = search.get("ref");
  const query = new URLSearchParams({ path });
  if (ref) query.set("ref", ref);
  return proxyAdmin(request, {
    chemin: `/v1/admin/sites/${encodeURIComponent(siteId)}/code/file`,
    search: `?${query.toString()}`,
  });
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

  const reauthentification = await exigerReauthentification(request, authorization.email);
  if (reauthentification) return reauthentification;

  const { siteId } = await context.params;
  const invalide = siteInvalide(siteId);
  if (invalide) return invalide;

  return proxyAdmin(request, {
    chemin: `/v1/admin/sites/${encodeURIComponent(siteId)}/code/file`,
    method: "PUT",
  });
}
