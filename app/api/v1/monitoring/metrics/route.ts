import { NextResponse } from "next/server";

import { autoriserCron } from "@/lib/cron-auth";
import { requirePlatformPermission } from "@/lib/platform-admin-auth";
import { lireMetriques } from "@/lib/monitoring/collector";
import { getAdminClient } from "@/lib/supabase-admin";

/**
 * Endpoint de métriques au format Prometheus.
 *
 * GET /api/v1/monitoring/metrics
 *
 * Retourne les métriques brutes au format texte Prometheus pour ingestion
 * par un serveur de monitoring externe.
 */
export async function GET(request: Request) {
  if (!autoriserCron(request)) {
    const autorisation = await requirePlatformPermission(request, "security.view");
    if ("response" in autorisation) return autorisation.response;
  }

  const supabase = getAdminClient();
  const { metriques, error } = await lireMetriques(supabase);
  if (error) {
    return NextResponse.json({ error: "Impossible de lire les métriques." }, { status: 500 });
  }

  const totalRequetes = metriques.reduce((a, m) => a + (m.totalAppels ?? 0), 0);
  const totalEchecs = metriques.reduce((a, m) => a + (m.totalEchecs ?? 0), 0);
  const tauxErreur = totalRequetes > 0 ? Math.round((totalEchecs / totalRequetes) * 100 * 100) / 100 : 0;
  const tempsReponseMoyen =
    metriques.length > 0 ? Math.round(metriques.reduce((a, m) => a + (m.tempsMoyenMs ?? 0), 0) / metriques.length) : 0;
  const connexionsActives = metriques.length;

  const lignes: string[] = [];
  lignes.push("# HELP mgs_connexion_total Nombre total d'appels par chemin.");
  lignes.push("# TYPE mgs_connexion_total counter");
  lignes.push("# HELP mgs_connexion_echecs_total Nombre total d'échecs par chemin.");
  lignes.push("# TYPE mgs_connexion_echecs_total counter");
  lignes.push("# HELP mgs_connexion_taux_reussite Taux de réussite par chemin (%).");
  lignes.push("# TYPE mgs_connexion_taux_reussite gauge");
  lignes.push("# HELP mgs_connexion_temps_moyen_ms Temps moyen de réponse par chemin (ms).");
  lignes.push("# TYPE mgs_connexion_temps_moyen_ms gauge");

  for (const m of metriques) {
    const label = `chemin="${m.chemin}"`;
    lignes.push(`mgs_connexion_total{${label}} ${m.totalAppels}`);
    lignes.push(`mgs_connexion_echecs_total{${label}} ${m.totalEchecs}`);
    lignes.push(`mgs_connexion_taux_reussite{${label}} ${m.tauxReussite ?? 100}`);
    lignes.push(`mgs_connexion_temps_moyen_ms{${label}} ${m.tempsMoyenMs}`);
  }

  lignes.push("# EOF");

  return NextResponse.json(
    { metrics: lignes.join("\n"), summary: { totalRequetes, tauxErreur, tempsReponseMoyen, connexionsActives } },
    { headers: { "Cache-Control": "no-store", "Content-Type": "text/plain; version=0.0.4" } },
  );
}