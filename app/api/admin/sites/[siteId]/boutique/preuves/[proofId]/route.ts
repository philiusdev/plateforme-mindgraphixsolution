import { NextResponse } from "next/server";

import { exigerReauthentification } from "@/lib/admin-step-up-http";
import { proxyAdmin } from "@/lib/mgs-api/admin-proxy";
import { requirePlatformPermission } from "@/lib/platform-admin-auth";

/**
 * Revue d'une preuve de paiement Royal Shop depuis la fiche.
 *
 * Relais de `PATCH /v1/payment-proofs/:preuveId/review` avec
 * `{ statut: "approuvee" }` ou `{ statut: "refusee", motifRefus }` —
 * `mgs-vps` borne le motif a 5-500 caracteres et refuse les preuves
 * deja traitees ou les commandes terminees (409).
 *
 * Garde console : `sites.manage` + code personnel. Cote `mgs-vps`, geste
 * d'acces `sensible` : administrateur plateforme ou proprietaire/admin
 * du tenant, avec marque TOTP verifiee pour l'administrateur plateforme.
 * FasoMode n'a pas de route de revue dediee : sa revue passe par le
 * corps complet de la commande (`boutique/commandes/[orderId]`).
 */
export const maxDuration = 60;

const SITE_ID_ECART = /^[0-9a-f-]{36}$/i;

export async function PATCH(
  request: Request,
  context: { params: Promise<{ siteId: string; proofId: string }> },
) {
  const authorization = await requirePlatformPermission(request, "sites.manage");
  if ("response" in authorization) return authorization.response;

  const reauthentification = await exigerReauthentification(request, authorization.email);
  if (reauthentification) return reauthentification;

  const { siteId, proofId } = await context.params;
  if (!SITE_ID_ECART.test(siteId) || !proofId) {
    return NextResponse.json({ error: "Identifiant de site ou de preuve invalide." }, { status: 400 });
  }

  return proxyAdmin(request, {
    chemin: `/v1/payment-proofs/${encodeURIComponent(proofId)}/review`,
    method: "PATCH",
  });
}
