import { NextResponse } from "next/server";

import { exigerCodePersonnel } from "@/lib/admin-step-up-http";
import { proxyAdmin } from "@/lib/mgs-api/admin-proxy";
import { requirePlatformPermission } from "@/lib/platform-admin-auth";
import { roleAutorisePermission } from "@/lib/permissions-administration";

/**
 * Liaison du depot GitHub d'un site.
 *
 * `mgs-vps` lit la liaison (`{ github_repository, compte_github_id }`),
 * verifie le depot aupres de GitHub et rattache le nouveau compte en
 * comparant l'attendu (`expected_repository`, `expected_compte_id`) : les
 * conflits 409 et les refus 404/502/503 viennent de l'API.
 *
 * La console garde ses verrous : lecture `development.view` + role
 * `github.view` ; ecriture `development.edit`, roles `development.edit` et
 * `github.manage`, et confirmation par code personnel. L'ancienne limite de
 * frequence fournisseur, consommee dans Supabase via RPC, n'est plus appelee
 * ici : elle est a porter par `mgs-vps`, qui journalise l'ecriture.
 */
export async function GET(
  request: Request,
  { params }: { params: Promise<{ siteId: string }> },
) {
  const authorization = await requirePlatformPermission(request, "development.view");
  if ("response" in authorization) return authorization.response;
  if (!roleAutorisePermission(authorization.role, "github.view")) {
    return NextResponse.json({ error: "Accès au dépôt refusé." }, { status: 403 });
  }

  const { siteId } = await params;
  return proxyAdmin(request, {
    chemin: `/v1/admin/sites/${encodeURIComponent(siteId)}/github-repository`,
  });
}

export async function POST(
  request: Request,
  { params }: { params: Promise<{ siteId: string }> },
) {
  const authorization = await requirePlatformPermission(request, "development.edit");
  if ("response" in authorization) return authorization.response;
  if (
    !roleAutorisePermission(authorization.role, "development.edit") ||
    !roleAutorisePermission(authorization.role, "github.manage")
  ) {
    return NextResponse.json({ error: "Votre rôle ne permet pas de rattacher un dépôt GitHub." }, { status: 403 });
  }

  const confirmation = await exigerCodePersonnel(request, authorization.email);
  if (confirmation) return confirmation;

  const { siteId } = await params;
  return proxyAdmin(request, {
    chemin: `/v1/admin/sites/${encodeURIComponent(siteId)}/github-repository`,
  });
}
