import { NextResponse } from "next/server";

import {
  STATUT_ENDPOINT_ABSENT,
  corpsEndpointAbsent,
} from "@/lib/mgs-api/endpoint-absent";

/**
 * API Analytics par site : indisponible sans mgs.
 *
 * GET /api/v1/analytics
 *
 * Le rapport lisait `evenements_analytics` dans Supabase, scope par cle
 * de site (`lib/analytics/tracker` et `lib/analytics/reports`,
 * supprimes). mgs-vps agrege l'activite des clients pour la console
 * (`/v1/admin/activite-clients`, session administrateur), mais aucun
 * endpoint equivalent authentifie par cle de site, avec les memes
 * periode, compteurs et conversion. On repond donc 501 explicite :
 * aucun chiffre n'est invente pour remplir l'ancien contrat, et les
 * agregats administrateur existants restent servis par leur route.
 */
export async function GET() {
  return NextResponse.json(
    corpsEndpointAbsent({
      code: "ANALYTICS_MGS_ABSENTS",
      raison:
        "Aucun endpoint analytics par site sur mgs-vps : les événements qui alimentaient ce rapport n'ont plus de source côté console.",
      remplacement: "/v1/admin/activite-clients (console, session administrateur requise)",
    }),
    { status: STATUT_ENDPOINT_ABSENT, headers: { "Cache-Control": "no-store" } },
  );
}
