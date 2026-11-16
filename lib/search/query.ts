// Moteur de recherche full-text avec filtres avancés pour la plateforme MGS.
// Fournit des capacités de recherche avancées sur les entités indexées.

import type { SupabaseClient } from "@supabase/supabase-js";

import { celluleCsv } from "../admin-csv.ts";

/** Effectue une recherche avancée avec filtres complexes. */
export async function avancée(
  supabase: SupabaseClient,
  query: string,
  filters: {
    types?: Array<"demande" | "message" | "facture" | "offre" | "prestation">;
    dateDebut?: string;
    dateFin?: string;
    minScore?: number;
    maxResults?: number;
  } = {}
): Promise<{
  results: Array<{
    id: string;
    title: string;
    type: string;
    score: number;
    matchFields: Record<string, string[]>;
  }>;
  total: number;
}> {
  // Recherche de base dans l'index
  let queryBuilder = supabase
    .from("search_index")
    .select("*", { count: "exact" })
    .textSearch("titre", query, { type: "plain" });

  // Application des filtres de type
  if (filters.types && filters.types.length > 0) {
    const typeConditions = filters.types.map((t) => `type.eq.${t}`).join(",");
    queryBuilder = queryBuilder.or(typeConditions);
  }

  // Filtres de date
  if (filters.dateDebut) {
    queryBuilder = queryBuilder.gte("created_at", filters.dateDebut);
  }
  if (filters.dateFin) {
    queryBuilder = queryBuilder.lte("created_at", filters.dateFin);
  }

  // Tri par pertinence (score) et limite
  if (filters.maxResults) {
    queryBuilder = queryBuilder.limit(filters.maxResults);
  }

  const { data, error, count } = await queryBuilder;

  if (error) {
    console.error("❌ Erreur recherche avancée:", error);
    return { results: [], total: 0 };
  }

  const results: Array<{
    id: string;
    title: string;
    type: string;
    score: number;
    matchFields: Record<string, string[]>;
  }> = (data ?? []).map((row: any) => ({
    id: row.id,
    title: row.titre || row.sujet || row.id,
    type: row.type,
    score: row._rank ?? 1.0,
    matchFields: {
      titre: (row.titre || "").split(" ").filter((w: string) => query.toLowerCase().includes(w.toLowerCase())),
      sujet: (row.sujet || "").split(" ").filter((w: string) => query.toLowerCase().includes(w.toLowerCase())),
    },
  }));

  return {
    results,
    total: count ?? 0,
  };
}

/** Recherche par facettes - retourne des résultats groupés par catégorie. */
export async function parFacettes(
  supabase: SupabaseClient,
  query: string,
  filters?: Record<string, unknown>
): Promise<{
  results: Array<{
    id: string;
    title: string;
    type: string;
    score: number;
  }>;
  facets: Record<string, Record<string, number>>;
  total: number;
}> {
  // Effectuer la recherche de base
  const baseResultat = await import("./indexer").then(m => m.rechercher(supabase, query, {
    filters: filters as any,
    limit: 100,
  }));

  // Calculer les facettes à partir des résultats
  const facets: Record<string, Record<string, number>> = {
    type: {},
    statut: {},
  };

  for (const result of baseResultat.results) {
    // Compter par type
    const type = result.type;
    facets.type[type] = (facets.type[type] ?? 0) + 1;

    // Note: Les facettes de statut nécessiteraient une jointure avec la table originale
    // Pour l'instant, on laisse vide ou on peut enrichir plus tard
  }

  return {
    results: baseResultat.results,
    facets,
    total: baseResultat.total,
  };
}

/** Exporte les résultats de recherche vers un format donné. */
export function exporter(
  results: Array<{
    id: string;
    title: string;
    type: string;
    score: number;
  }>,
  format: "csv" | "json" = "json"
): string {
  if (format === "json") {
    return JSON.stringify(results, null, 2);
  }

  // Format CSV
  if (format === "csv") {
    if (results.length === 0) return "id,titre,type,score\n";

    const headers = Object.keys(results[0]);
    const headerRow = headers.map(celluleCsv).join(",");
    const dataRows = results.map((row) =>
      Object.values(row).map((val) => celluleCsv(val)).join(",")
    );

    return [headerRow, ...dataRows].join("\n");
  }

  return JSON.stringify(results);
}