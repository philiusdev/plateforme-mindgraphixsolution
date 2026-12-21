import { NextResponse } from "next/server";

import { exigerReauthentification } from "@/lib/admin-step-up-http";
import { proxyAdmin } from "@/lib/mgs-api/admin-proxy";
import { requirePlatformPermission } from "@/lib/platform-admin-auth";

/**
 * Publie le brouillon CMS d'un site client via le relais admin MGS.
 *
 * La publication est destructive et invalide le cache public : elle exige le
 * role sites.manage et le code personnel avant tout appel au service.
 */
export const maxDuration = 60;

const SITE_ID_ECART = /^[0-9a-f-]{36}$/i;

export async function POST(
  request: Request,
  context: { params: Promise<{ siteId: string }> },
) {
  const authorization = await requirePlatformPermission(request, "sites.manage");
  if ("response" in authorization) return authorization.response;

  const reauthentification = await exigerReauthentification(request, authorization.email);
  if (reauthentification) return reauthentification;

  const { siteId } = await context.params;
  if (!SITE_ID_ECART.test(siteId)) {
    return NextResponse.json(
      { error: "Identifiant de site invalide." },
      { status: 400, headers: { "Cache-Control": "no-store, private" } },
    );
  }

  return proxyAdmin(request, {
    chemin: `/v1/admin/sites/${encodeURIComponent(siteId)}/cms/publish`,
    method: "POST",
    body: "{}",
  });
}
