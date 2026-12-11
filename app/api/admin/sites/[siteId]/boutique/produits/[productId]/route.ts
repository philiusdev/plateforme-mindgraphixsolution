import { NextResponse } from "next/server";

import { exigerReauthentification } from "@/lib/admin-step-up-http";
import { proxyAdmin } from "@/lib/mgs-api/admin-proxy";
import { requirePlatformPermission } from "@/lib/platform-admin-auth";

/**
 * Ecriture d'un produit de boutique depuis la fiche.
 *
 * Deux contrats reels selon la boutique (`?slug=`) :
 *   - royal-shop : `PUT /v1/products/:productId`, modification partielle
 *     (nom, prix, statut, stock absolu, description, categorie, taille,
 *     etat, reference, devise, images) ;
 *   - faso-mode : `PUT /v1/admin/faso/products/:id`, objet complet et
 *     strict — l'ecran renvoie la fiche lue, champs modifies seulement.
 *
 * Garde console : `sites.manage` + code personnel. Cotes `mgs-vps`, les
 * deux routes exigent l'acces tenant en ecriture (plateforme ou
 * proprietaire/admin du tenant) ; FasoMode exige en plus la marque TOTP.
 */
export const maxDuration = 60;

const SITE_ID_ECART = /^[0-9a-f-]{36}$/i;

export async function PUT(
  request: Request,
  context: { params: Promise<{ siteId: string; productId: string }> },
) {
  const authorization = await requirePlatformPermission(request, "sites.manage");
  if ("response" in authorization) return authorization.response;

  const reauthentification = await exigerReauthentification(request, authorization.email);
  if (reauthentification) return reauthentification;

  const { siteId, productId } = await context.params;
  if (!SITE_ID_ECART.test(siteId) || !productId) {
    return NextResponse.json({ error: "Identifiant de site ou de produit invalide." }, { status: 400 });
  }

  const slug = new URL(request.url).searchParams.get("slug");
  if (slug !== "royal-shop" && slug !== "faso-mode") {
    return NextResponse.json({ error: "Boutique non reconnue : produit non enregistré." }, { status: 400 });
  }

  return proxyAdmin(request, {
    chemin:
      slug === "royal-shop"
        ? `/v1/products/${encodeURIComponent(productId)}`
        : `/v1/admin/faso/products/${encodeURIComponent(productId)}`,
    method: "PUT",
  });
}
