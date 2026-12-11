import { NextResponse } from "next/server";

import {
  STATUT_ENDPOINT_ABSENT,
  corpsEndpointAbsent,
} from "@/lib/mgs-api/endpoint-absent";

/**
 * Export brut des evenements analytics : indisponible sans mgs.
 *
 * GET /api/v1/analytics/export
 *
 * L'export lisait les lignes brutes de `evenements_analytics` dans
 * Supabase. Aucun endpoint mgs ne les expose par cle de site, et un
 * export vide ou partiel serait pire qu'un refus : l'appelant ne
 * distinguerait pas « aucun événement » de « source disparue ». On
 * repond donc 501 explicite, en JSON ou en CSV demande.
 */
export async function GET() {
  return NextResponse.json(
    corpsEndpointAbsent({
      code: "ANALYTICS_MGS_ABSENTS",
      raison:
        "Aucun endpoint d'export des événements analytics par site sur mgs-vps : aucune ligne n'a été exportée.",
      remplacement: "/v1/admin/activite-clients (console, session administrateur requise)",
    }),
    { status: STATUT_ENDPOINT_ABSENT, headers: { "Cache-Control": "no-store" } },
  );
}
