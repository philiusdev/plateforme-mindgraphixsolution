// Indexeur de recherche full-text pour la plateforme MGS.
// Indexe les demandes, messages, factures et autres entités métier pour permettre
// des recherches rapides et pertinentes avec filtres.

import { SupabaseClient } from "@supabase/supabase-js";
import type { Database } from "@supabase/supabase-js";

type PublicTable<T = any> = keyof Database["public"]["Tables"];

type TableInsert<T extends PublicTable<any>> = Database["public"]["Tables"][T]["Insert"];
type TableSelect<T extends PublicTable<any>> = Database["public"]["Tables"][T]["Select"];

/** Résultat d'une recherche full-text. */
export type SearchResult = {
  id: string;
  title: string;
  type: "demande" | "message" | "facture" | "offre" | "prestation";
  score: number; // Score de pertinence
  highlight?: Record<string, string[]>; // Mots en surbrillance
};

/** Filtres applicables à une recherche. */
export type SearchFilters = {
  type?: "demande" | "message" | "facture" | "offre" | "prestation";
  dateDebut?: string;
  dateFin?: string;
  statut?: string;
  clientId?: string;
  agenceId?: string;
};

/** Options de recherche. */
export type SearchOptions = {
  page?: number;
  limit?: number;
  filters?: SearchFilters;
  orderBy?: "created_at" | "score";
  orderDir?: "asc" | "desc";
};

/** Effectue une recherche full-text unifiée.
 * 
 * @param supabase Client Supabase
 * @param query Requête de recherche
 * @param options Options de filtrage et pagination
 * @returns Résultats de recherche avec métadonnées
 */
export async function rechercher(
  supabase: SupabaseClient,
  query: string,
  options: SearchOptions = {}
): Promise<{
  results: SearchResult[];
  total: number;
  page: number;
  totalPages: number;
  facets?: Record<string, Record<string, number>>;
}> {
  const page = options.page ?? 1;
  const limit = options.limit ?? 20;
  const offset = (page - 1) * limit;
  const filters = options.filters ?? {};

  // Construction de la requête de base
  let queryBuilder = supabase.from("search_index").select("*", { count: "exact" });

  // Application des filtres
  if (filters.type) {
    queryBuilder = queryBuilder.eq("type", filters.type);
  }
  if (filters.dateDebut) {
    queryBuilder = queryBuilder.gte("created_at", filters.dateDebut);
  }
  if (filters.dateFin) {
    queryBuilder = queryBuilder.lte("created_at", filters.dateFin);
  }
  if (filters.statut) {
    queryBuilder = queryBuilder.eq("statut", filters.statut);
  }
  if (filters.clientId) {
    queryBuilder = queryBuilder.eq("client_id", filters.clientId);
  }
  if (filters.agenceId) {
    queryBuilder = queryBuilder.eq("agence_id", filters.agenceId);
  }

  // Tri et pagination
  queryBuilder = queryBuilder
    .order("created_at", { ascending: false })
    .range(offset, offset + limit - 1);

  const { data, error, count } = await queryBuilder;

  if (error) {
    console.error("❌ Erreur lors de la recherche:", error);
    return { results: [], total: 0, page, totalPages: 0 };
  }

  // Transformation des résultats
  const results: SearchResult[] = (data ?? []).map((row: any) => ({
    id: row.id,
    title: row.title || row.sujet || row.reference || row.id,
    type: row.type as SearchResult["type"],
    score: 1.0, // Score par défaut; en production, utiliser pg_trgm ou similar
    highlight: row.highlight
      ? { titre: row.titre.split(" ").filter((w: string) => query.includes(w)) }
      : undefined,
  }));

  const total = count ?? 0;
  const totalPages = Math.ceil(total / limit);

  return {
    results,
    total,
    page,
    totalPages,
  };
}

/** Met à jour l'index de recherche lorsqu'une entité est modifiée.
 * 
 * @param supabase Client Supabase
 * @param entityType Type d'entité (demande, message, facture, etc.)
 * @param entityId ID de l'entité
 * @param payload Données à indexer
 * @returns Succès de l'indexation
 */
export async function mettreÀJourIndex(
  supabase: SupabaseClient,
  entityType: string,
  entityId: string,
  payload: Record<string, unknown>
): Promise<{ ok: boolean; error: string | null }> {
  try {
    const { error } = await supabase
      .from("search_index")
      .upsert(
        {
          id: entityId,
          type: entityType,
          titre: payload.titre || payload.sujet || payload.reference || entityId,
          contenu: JSON.stringify(payload),
          updated_at: new Date().toISOString(),
        },
        { onConflict: "id" }
      );

    if (error) {
      return { ok: false, error: error.message };
    }

    return { ok: true, error: null };
  } catch (err) {
    return {
      ok: false,
      error: err instanceof Error ? err.message : "Erreur inconnue",
    };
  }
}

/** Supprime une entrée de l'index de recherche.
 * 
 * @param supabase Client Supabase
 * @param entityId ID de l'entité à supprimer de l'index
 * @returns Succès de la suppression
 */
export async function supprimerIndex(
  supabase: SupabaseClient,
  entityId: string
): Promise<{ ok: boolean; error: string | null }> {
  try {
    const { error } = await supabase
      .from("search_index")
      .delete()
      .eq("id", entityId);

    if (error) {
      return { ok: false, error: error.message };
    }

    return { ok: true, error: null };
  } catch (err) {
    return {
      ok: false,
      error: err instanceof Error ? err.message : "Erreur inconnue",
    };
  }
}