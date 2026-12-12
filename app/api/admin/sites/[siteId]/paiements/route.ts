import { NextResponse } from "next/server";

import { exigerReauthentification } from "@/lib/admin-step-up-http";
import { verifierOrigineMutation } from "@/lib/admin-origines";
import { proxyAdmin } from "@/lib/mgs-api/admin-proxy";
import { requirePlatformPermission } from "@/lib/platform-admin-auth";

/**
 * Moyens de paiement d'un site (formats `table` et `jsonb_settings`).
 *
 * `mgs-vps` lit et ecrit le magasin du site dans les deux formats et rend
 * `{ tenant, config }`, la forme consommee par
 * `components/admin/panneau-site-paiements.tsx` (y compris `config.secrets`
 * en lecture jsonb, jamais journalise ici).
 *
 * La console garde l'ordre historique des refus : en `PATCH`, l'origine est
 * verifiee avant la permission (`sites.manage`) ; en `GET`, `sites.view`
 * suffit. Les 400 de corps et de doublon viennent de l'API.
 *
 * Ecriture : le handler mgs lu en lecture seule ne valide que la session et
 * `sites.manage` — aucun code personnel en session fraiche. La console ajoute
 * donc `exigerReauthentification` apres la permission, comme les routes code
 * et env voisines : meme patron, jamais affaibli.
 */
export const maxDuration = 30;

const ENTETES = { "cache-control": "no-store, private" };

export async function GET(
  request: Request,
  { params }: { params: Promise<{ siteId: string }> },
) {
  const authorization = await requirePlatformPermission(request, "sites.view");
  if ("response" in authorization) {
    authorization.response.headers.set("cache-control", "no-store, private");
    return authorization.response;
  }

  const { siteId } = await params;
  return proxyAdmin(request, {
    chemin: `/v1/admin/sites/${encodeURIComponent(siteId)}/paiements`,
  });
}

export async function PATCH(
  request: Request,
  { params }: { params: Promise<{ siteId: string }> },
) {
  const refus = verifierOrigineMutation(request);
  if (refus) {
    return NextResponse.json({ error: "Origine refusée." }, { status: 403, headers: ENTETES });
  }

  const authorization = await requirePlatformPermission(request, "sites.manage");
  if ("response" in authorization) {
    authorization.response.headers.set("cache-control", "no-store, private");
    return authorization.response;
  }

  const reauthentification = await exigerReauthentification(request, authorization.email);
  if (reauthentification) return reauthentification;

  const { siteId } = await params;
  return proxyAdmin(request, {
    chemin: `/v1/admin/sites/${encodeURIComponent(siteId)}/paiements`,
  });
}
