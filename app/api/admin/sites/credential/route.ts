import { NextResponse } from "next/server";

import { exigerReauthentification } from "@/lib/admin-step-up-http";
import { proxyAdmin } from "@/lib/mgs-api/admin-proxy";
import { requirePlatformPermission } from "@/lib/platform-admin-auth";
import { roleAutorisePermission } from "@/lib/permissions-administration";

/**
 * Rotation des identifiants techniques d'un site.
 *
 * `mgs-vps` vérifie `sites.credentials.manage` et `secrets.manage`, exige une
 * session ouverte depuis moins de 10 minutes (`SESSION_NON_FRAICHE`),
 * révoque l'ancienne paire dans la même transaction, ne stocke que l'empreinte
 * SHA-256 du secret et journalise l'opération. La console ne manipule plus la
 * clé de service Supabase ni la phrase de sécurité historique.
 */
export async function POST(request: Request) {
  const authorization = await requirePlatformPermission(request, "sites.credentials.manage");
  if ("response" in authorization) return authorization.response;
  if (!roleAutorisePermission(authorization.role, "secrets.manage")) {
    return NextResponse.json(
      { error: "Droits insuffisants pour gérer les secrets.", code: "ACCES_REFUSE" },
      { status: 403 },
    );
  }

  const reauthentification = await exigerReauthentification(request, authorization.email);
  if (reauthentification) return reauthentification;

  return proxyAdmin(request, { chemin: "/v1/admin/sites/credential" });
}
