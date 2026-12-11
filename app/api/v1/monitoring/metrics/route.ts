import { NextResponse } from "next/server";

import {
  STATUT_ENDPOINT_ABSENT,
  corpsEndpointAbsent,
} from "@/lib/mgs-api/endpoint-absent";

/**
 * Endpoint de metriques au format Prometheus : indisponible sans mgs.
 *
 * GET /api/v1/monitoring/metrics
 *
 * Les metriques lues ici vivaient dans la table `monitoring_metrics` de
 * Supabase, alimentee par le collecteur de la console
 * (`lib/monitoring/collector`, supprime). mgs-vps n'expose aucun endpoint
 * de metriques Prometheus (verifie : `/api/v1/monitoring/metrics` sur mgs
 * repond 404), et une seule sonde `/health` ne permet pas de fabriquer
 * honnetement des compteurs par chemin. On repond donc 501 explicite,
 * plutot qu'un texte Prometheus vide ou invente.
 */
export async function GET() {
  return NextResponse.json(
    corpsEndpointAbsent({
      code: "METRIQUES_MGS_ABSENTES",
      raison:
        "Aucun endpoint de métriques Prometheus sur mgs-vps : les compteurs par chemin de la console n'ont plus de source.",
    }),
    { status: STATUT_ENDPOINT_ABSENT, headers: { "Cache-Control": "no-store" } },
  );
}
