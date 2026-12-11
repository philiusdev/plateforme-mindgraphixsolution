import { NextResponse } from "next/server";

import {
  STATUT_ENDPOINT_ABSENT,
  corpsEndpointAbsent,
} from "@/lib/mgs-api/endpoint-absent";

/**
 * Resolution d'une alerte de monitoring par site : indisponible sans mgs.
 *
 * PATCH /api/v1/monitoring/alerts/[id]
 *
 * Meme constat que le listing des alertes : aucun endpoint mgs
 * authentifie par cle de site ne liste ni ne resout d'alerte. On ne
 * marque donc rien comme resolu — repondre un succes serait un faux
 * acquittement, exactement ce qu'un appelant de supervision ne doit pas
 * recevoir.
 */
export async function PATCH() {
  return NextResponse.json(
    corpsEndpointAbsent({
      code: "ALERTES_MGS_ABSENTES",
      raison:
        "Aucun endpoint de résolution d'alerte par site sur mgs-vps : aucune alerte n'a été modifiée.",
      remplacement: "/v1/admin/notifications (console, session administrateur requise)",
    }),
    { status: STATUT_ENDPOINT_ABSENT, headers: { "Cache-Control": "no-store" } },
  );
}
