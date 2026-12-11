// Moteur de recherche avancee : retire de la console.
//
// L'index vivait dans la table `search_index`. Les fonctions de lecture
// levent un refus explicite ; seul l'export pur d'une liste deja obtenue
// par l'appelant est conserve (format CSV neutre, donc sur).

import { celluleCsv } from "../admin-csv.ts";

const RECHERCHE_RETIREE =
  "RECHERCHE_V1_RETIREE: la recherche v1 de la console est arrêtée, aucun index n'est lu ici.";

/** Effectue une recherche avancee : refuse, aucun index n'est lu ici. */
export async function avancée(
  _client: unknown,
  _query: string,
  _filters: {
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
  void _client;
  void _query;
  void _filters;
  throw new Error(RECHERCHE_RETIREE);
}

/** Recherche par facettes : refuse, meme decision que ci-dessus. */
export async function parFacettes(
  _client: unknown,
  _query: string,
  _filters?: Record<string, unknown>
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
  void _client;
  void _query;
  void _filters;
  throw new Error(RECHERCHE_RETIREE);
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
