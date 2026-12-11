import { NextResponse } from "next/server";

import { exigerReauthentification } from "@/lib/admin-step-up-http";
import { proxyAdmin } from "@/lib/mgs-api/admin-proxy";
import { requirePlatformPermission } from "@/lib/platform-admin-auth";

/**
 * Changement de statut (et, pour FasoMode, revue de preuve via le corps
 * complet) d'une commande depuis la fiche.
 *
 * Deux contrats reels selon la boutique (`?slug=`) :
 *   - royal-shop : `PATCH /v1/orders/:commandeId` avec `{ statut }` —
 *     `mgs-vps` refuse en 409 toute transition depuis une commande
 *     terminee (`annulee`/`livree`) ;
 *   - faso-mode : `PUT /v1/me/faso/orders/:id` avec le corps complet de
 *     la commande lue (statut, statut de preuve, articles, montants) —
 *     l'administrateur FasoMode marque TOTP y est recalcule au catalogue.
 *
 * Garde console : `sites.manage` + code personnel. Cotes `mgs-vps`,
 * acces tenant en ecriture ; FasoMode exige en plus la marque TOTP.
 */
export const maxDuration = 60;

const SITE_ID_ECART = /^[0-9a-f-]{36}$/i;

export async function PATCH(
  request: Request,
  context: { params: Promise<{ siteId: string; orderId: string }> },
) {
  const authorization = await requirePlatformPermission(request, "sites.manage");
  if ("response" in authorization) return authorization.response;

  const reauthentification = await exigerReauthentification(request, authorization.email);
  if (reauthentification) return reauthentification;

  const { siteId, orderId } = await context.params;
  if (!SITE_ID_ECART.test(siteId) || !orderId) {
    return NextResponse.json({ error: "Identifiant de site ou de commande invalide." }, { status: 400 });
  }

  const slug = new URL(request.url).searchParams.get("slug");
  if (slug !== "royal-shop" && slug !== "faso-mode") {
    return NextResponse.json({ error: "Boutique non reconnue : commande non modifiée." }, { status: 400 });
  }

  return proxyAdmin(request, {
    chemin:
      slug === "royal-shop"
        ? `/v1/orders/${encodeURIComponent(orderId)}`
        : `/v1/me/faso/orders/${encodeURIComponent(orderId)}`,
    method: slug === "royal-shop" ? "PATCH" : "PUT",
  });
}
