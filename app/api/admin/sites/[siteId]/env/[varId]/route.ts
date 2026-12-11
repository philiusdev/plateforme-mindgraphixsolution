import { NextResponse } from "next/server";

import { exigerReauthentification } from "@/lib/admin-step-up-http";
import { proxyAdmin } from "@/lib/mgs-api/admin-proxy";
import { requirePlatformPermission } from "@/lib/platform-admin-auth";
import { roleAutorisePermission } from "@/lib/permissions-administration";

/**
 * Mise a jour et suppression d'une variable d'environnement d'un site.
 *
 * Meme double verrou que la creation (`env/route.ts`) : `sites.credentials.manage`,
 * le role `secrets.manage` et la confirmation par code personnel. `mgs-vps`
 * applique le changement sur le projet Vercel ; la console relaie.
 */
export const maxDuration = 60;

export async function PATCH(
  request: Request,
  { params }: { params: Promise<{ siteId: string; varId: string }> },
) {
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

  const { siteId, varId } = await params;
  return proxyAdmin(request, {
    chemin: `/v1/admin/sites/${encodeURIComponent(siteId)}/env/${encodeURIComponent(varId)}`,
  });
}

export async function DELETE(
  request: Request,
  { params }: { params: Promise<{ siteId: string; varId: string }> },
) {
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

  const { siteId, varId } = await params;
  return proxyAdmin(request, {
    chemin: `/v1/admin/sites/${encodeURIComponent(siteId)}/env/${encodeURIComponent(varId)}`,
  });
}
