// Import et restauration de donnees : refuses depuis la console.
//
// Restaurer passe par le VPS (`infra/scripts/restore.sh`), jamais par un
// upsert depuis la console. `restaurerDonnees` leve un refus explicite au
// lieu de rapporter des tables restaurees qui ne le seraient pas.

import type { ExportComplet, TableExport } from "./exporter";

/** Résultat d'une importation. */
export type ResultatImport = {
  tablesRestaurees: number;
  lignesRestaurees: number;
  erreurs: string[];
};

/**
 * Restaure les donnees d'un export : refuse, la restauration depuis la
 * console est arretee. Le premier parametre est conserve pour les
 * appelants historiques ; aucune table n'est ecrite ici.
 */
export async function restaurerDonnees(
  _client: unknown,
  _exportData: ExportComplet,
): Promise<ResultatImport> {
  void _client;
  void _exportData;
  throw new Error(
    "SAUVEGARDES_V1_RETIREE: la restauration depuis la console est refusée ; utilisez infra/scripts/restore.sh sur le VPS.",
  );
}

/**
 * Valide la structure d'un export avant importation.
 */
export function validerExport(exportData: unknown): exportData is ExportComplet {
  if (!exportData || typeof exportData !== "object") return false;
  const e = exportData as ExportComplet;
  return Boolean(
    e.id &&
    e.dateExport &&
    e.version &&
    Array.isArray(e.tables) &&
    e.tables.every(
      (t: TableExport) =>
        t.nom && typeof t.nombreLignes === "number" && Array.isArray(t.donnees),
    ),
  );
}
