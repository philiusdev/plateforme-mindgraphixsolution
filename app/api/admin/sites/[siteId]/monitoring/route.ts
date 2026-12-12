import { NextResponse } from "next/server";

import { proxyAdmin } from "@/lib/mgs-api/admin-proxy";
import { requirePlatformPermission } from "@/lib/platform-admin-auth";

/**
 * Monitoring recent d'un site (`GET /v1/admin/sites/:siteId/monitoring`).
 *
 * Relais fin vers `mgs-vps`, qui rend `{ site_id, fenetre_minutes: 60,
 * requetes, erreurs, par_endpoint, alertes }` : metriques des 60 dernieres
 * minutes et alertes derivees, avec leur etat d'acquittement persiste.
 * Permission `sites.view`, la meme que la fiche du site et les analytics.
 */
export const maxDuration = 30;

const SITE_ID_ECART = /^[0-9a-f-]{36}$/i;

export async function GET(
  request: Request,
  context: { params: Promise<{ siteId: string }> },
) {
  const authorization = await requirePlatformPermission(request, "sites.view");
  if ("response" in authorization) return authorization.response;

  const { siteId } = await context.params;
  if (!SITE_ID_ECART.test(siteId)) {
    return NextResponse.json({ error: "Identifiant de site invalide." }, { status: 400 });
  }

  return proxyAdmin(request, {
    chemin: `/v1/admin/sites/${encodeURIComponent(siteId)}/monitoring`,
  });
}
