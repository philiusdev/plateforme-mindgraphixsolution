import { NextResponse } from "next/server";

import { proxyAdmin } from "@/lib/mgs-api/admin-proxy";
import { requirePlatformPermission } from "@/lib/platform-admin-auth";

/**
 * Historique des sondes d'un site (`GET /v1/admin/sites/:siteId/sondes`).
 *
 * Relais fin vers `mgs-vps`, qui rend `{ site_id, sondes }` : les derniers
 * passages persistes (`reachable`, `http_status`, `probed_at`), plus recent
 * d'abord. Permission `sites.view`, la meme que la fiche du site et le
 * monitoring voisin. Le parametre `limite` est borne ici avant transmission
 * (defaut 50, maximum 200) : meme regle que le service, aucun passage
 * supplementaire ne peut etre demande par la console.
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

  const brut = Number(new URL(request.url).searchParams.get("limite") ?? 50);
  const limite = Number.isSafeInteger(brut) && brut > 0 ? Math.min(brut, 200) : 50;

  return proxyAdmin(request, {
    chemin: `/v1/admin/sites/${encodeURIComponent(siteId)}/sondes`,
    search: `?limite=${limite}`,
  });
}
