import { NextResponse } from "next/server";

import { exigerReauthentification } from "@/lib/admin-step-up-http";
import { proxyAdmin } from "@/lib/mgs-api/admin-proxy";
import { roleAutorisePermission } from "@/lib/permissions-administration";
import { requirePlatformPermission } from "@/lib/platform-admin-auth";

/**
 * Readiness et reprise de creation GitHub/Vercel d'un site.
 *
 * Les deux lectures de configuration et toute la creation (depot prive, projet
 * Vercel, variables MGS_*, invitation du responsable) sont portees par
 * `mgs-vps`. La console ne lit plus les jetons fournisseurs : elle relaie la
 * demande avec la permission `sites.provision`, la confirmation par code
 * personnel et le role `secrets.manage`.
 *
 * Le 503 de configuration incomplete et le 409 de reprise impossible viennent
 * de l'API ; aucun projet n'est simule ici.
 */
const CHEMIN = "/v1/admin/sites/deploy";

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

  return proxyAdmin(request, {
    chemin: CHEMIN,
    search: new URL(request.url).search,
  });
}
