import { NextResponse } from "next/server";

import { proxyAdmin } from "@/lib/mgs-api/admin-proxy";
import { requirePlatformPermission } from "@/lib/platform-admin-auth";

/**
 * Commandes FasoMode depuis la fiche du site.
 *
 * Relais de `GET /v1/me/faso/orders` : `mgs-vps` resout l'espace depuis
 * la session (profil FasoMode), limite au compte sauf pour son
 * administrateur marque TOTP, qui voit la boutique entiere. La console
 * garde `sites.view` en lecture et borne la fenetre a 100 commandes —
 * l'historique complet reste dans l'administration FasoMode.
 */
export const maxDuration = 60;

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

  const slug = new URL(request.url).searchParams.get("slug");
  if (slug !== "faso-mode") {
    return NextResponse.json(
      { error: "Cette liste de commandes ne concerne que faso-mode ; royal-shop passe par l’instantané de boutique." },
      { status: 400 },
    );
  }

  return proxyAdmin(request, {
    chemin: "/v1/me/faso/orders",
    search: "?limit=100",
  });
}
