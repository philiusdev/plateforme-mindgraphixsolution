import { NextResponse } from "next/server";

import { proxyAdmin } from "@/lib/mgs-api/admin-proxy";
import { requirePlatformPermission } from "@/lib/platform-admin-auth";

/**
 * Produits FasoMode depuis la fiche du site.
 *
 * Relais de `GET /v1/admin/faso/products` : `mgs-vps` y exige session
 * marquee TOTP, profil FasoMode et role plateforme proprietaire/
 * administrateur — la console garde seulement `sites.view` en lecture.
 * Royal Shop lit ses produits dans l'instantane (`boutique/snapshot`) ;
 * ce relais refuse donc tout autre slug plutot que de deviner.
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
      { error: "Cette liste de produits ne concerne que faso-mode ; royal-shop passe par l’instantané de boutique." },
      { status: 400 },
    );
  }

  return proxyAdmin(request, { chemin: "/v1/admin/faso/products" });
}
