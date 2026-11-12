// Collecteur de métriques de monitoring.
//
// Enregistre les métriques de connexion (taux de réussite, temps de réponse,
// échecs) pour chaque chemin d'API, afin d'alimenter le dashboard de santé
// et les règles d'alerte.

import type { SupabaseClient } from "@supabase/supabase-js";

/** Métrique brute à enregistrer. */
export type MetriqueBrute = {
  chemin: string;
  statut: "ok" | "degrade" | "panne";
  totalAppels: number;
  totalEchecs: number;
  tempsMoyenMs: number;
  tauxReussite?: number;
};

/**
 * Enregistre ou met à jour une métrique de monitoring pour un chemin d'API.
 *
 * Utilise un upsert pour agréger les données sur la même fenêtre de temps.
 */
export async function enregistrerMetrique(
  supabase: SupabaseClient,
  metrique: MetriqueBrute,
): Promise<{ ok: boolean; error: string | null }> {
  const maintenant = new Date().toISOString();
  const tauxReussite =
    metrique.totalAppels === 0
      ? 100
      : Math.round(((metrique.totalAppels - metrique.totalEchecs) / metrique.totalAppels) * 100 * 100) / 100;

  const { error } = await supabase
    .from("monitoring_metrics")
    .upsert(
      {
        chemin: metrique.chemin,
        statut: metrique.statut,
        total_appels: metrique.totalAppels,
        total_echecs: metrique.totalEchecs,
        taux_reussite: tauxReussite,
        temps_moyen_ms: metrique.tempsMoyenMs,
        dernier_appel: maintenant,
        dernier_echec: metrique.statut === "panne" ? maintenant : null,
        updated_at: maintenant,
      },
      { onConflict: "chemin" },
    );

  if (error) {
    return { ok: false, error: error.message };
  }
  return { ok: true, error: null };
}

/**
 * Récupère les dernières métriques pour tous les chemins.
 */
export async function lireMetriques(
  supabase: SupabaseClient,
): Promise<{ metriques: MetriqueBrute[]; error: string | null }> {
  const { data, error } = await supabase
    .from("monitoring_metrics")
    .select("chemin,statut,total_appels,total_echecs,temps_moyen_ms,taux_reussite,created_at")
    .order("created_at", { ascending: false });

  if (error) {
    return { metriques: [], error: error.message };
  }

  return {
    metriques: (data ?? []).map((row) => ({
      chemin: row.chemin,
      statut: row.statut as "ok" | "degrade" | "panne",
      totalAppels: row.total_appels,
      totalEchecs: row.total_echecs,
      tempsMoyenMs: row.temps_moyen_ms,
      tauxReussite: row.taux_reussite,
    })),
    error: null,
  };
}