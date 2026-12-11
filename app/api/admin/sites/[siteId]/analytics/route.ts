import { NextResponse } from "next/server";

import { proxyAdmin } from "@/lib/mgs-api/admin-proxy";
import { requirePlatformPermission } from "@/lib/platform-admin-auth";

/**
 * Analytics d'appels d'un site (`GET /v1/admin/sites/:siteId/analytics`).
 *
 * Relais fin vers `mgs-vps`, qui rend `{ site_id, jours, series,
 * par_endpoint, dernier_appel, total_requetes, total_erreurs }`.
 * Permission `sites.view`, la meme que la fiche du site. Seules les
 * fenetres 7, 30 et 90 jours sont acceptees ; toute autre valeur est
 * refusee ici plutot que devinee.
 */
export const maxDuration = 30;

const SITE_ID_ECART = /^[0-9a-f-]{36}$/i;
const JOURS_AUTORISES = new Set(["7", "30", "90"]);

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

  const joursDemandes = new URL(request.url).searchParams.get("jours");
  const jours = joursDemandes ?? "30";
  if (!JOURS_AUTORISES.has(jours)) {
    return NextResponse.json({ error: "Fenêtre d’analyse invalide (7, 30 ou 90 jours)." }, { status: 400 });
  }

  return proxyAdmin(request, {
    chemin: `/v1/admin/sites/${encodeURIComponent(siteId)}/analytics`,
    search: `?jours=${jours}`,
  });
}
