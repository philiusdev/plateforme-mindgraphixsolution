// Indexeur de recherche : retire de la console.
//
// L'index vivait dans la table `search_index`. La route v1 repond `410`
// (voir `lib/arrets-console-payload.ts`) et mgs expose seulement la
// recherche globale de console. Les types restent pour les appelants qui
// manipulent leurs propres resultats ; les fonctions refusent
// explicitement au lieu de rendre un resultat vide presente comme reel.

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
  siteId?: string;
  tenantId?: string;
};

/** Options de recherche. */
export type SearchOptions = {
  page?: number;
  limit?: number;
  filters?: SearchFilters;
  orderBy?: "created_at" | "score";
  orderDir?: "asc" | "desc";
};

const RECHERCHE_RETIREE =
  "RECHERCHE_V1_RETIREE: la recherche v1 de la console est arrêtée, aucun index n'est lu ni écrit ici.";

/** Effectue une recherche unifiee : refuse, aucun index n'est lu ici. */
export async function rechercher(
  _client: unknown,
  _query: string,
  _options: SearchOptions = {}
): Promise<{
  results: SearchResult[];
  total: number;
  page: number;
  totalPages: number;
  facets?: Record<string, Record<string, number>>;
}> {
  void _client;
  void _query;
  void _options;
  throw new Error(RECHERCHE_RETIREE);
}

/** Met a jour l'index apres modification d'une entite : refuse. */
export async function mettreÀJourIndex(
  _client: unknown,
  _entityType: string,
  _entityId: string,
  _payload: Record<string, unknown>
): Promise<{ ok: boolean; error: string | null }> {
  void _client;
  void _entityType;
  void _entityId;
  void _payload;
  return { ok: false, error: RECHERCHE_RETIREE };
}

/** Supprime une entree de l'index : refuse, meme decision. */
export async function supprimerIndex(
  _client: unknown,
  _entityId: string
): Promise<{ ok: boolean; error: string | null }> {
  void _client;
  void _entityId;
  return { ok: false, error: RECHERCHE_RETIREE };
}
