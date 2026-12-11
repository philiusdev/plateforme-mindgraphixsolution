import { NextResponse } from "next/server";

import {
  STATUT_ENDPOINT_ABSENT,
  corpsEndpointAbsent,
} from "@/lib/mgs-api/endpoint-absent";

/**
 * API des alertes de monitoring par site : indisponible sans mgs.
 *
 * GET /api/v1/monitoring/alerts
 *
 * Les alertes vivaient dans `monitoring_alertes` de Supabase, scopees par
 * cle de site. mgs-vps porte les notifications de la console
 * (`/v1/admin/notifications`, session administrateur), mais aucun
 * equivalent authentifie par cle de site : reutiliser l'endpoint admin
 * exigerait de fabriquer une session, ce qu'une route de site ne doit
 * jamais faire. On repond donc 501 explicite, sans authentifier, sans
 * lire ni inventer la moindre alerte.
 */
export async function GET() {
  return NextResponse.json(
    corpsEndpointAbsent({
      code: "ALERTES_MGS_ABSENTES",
      raison:
        "Aucun endpoint d'alertes par site sur mgs-vps : les notifications de la console relèvent d'une session administrateur.",
      remplacement: "/v1/admin/notifications (console, session administrateur requise)",
    }),
    { status: STATUT_ENDPOINT_ABSENT, headers: { "Cache-Control": "no-store" } },
  );
}
