// Import et restauration de données depuis une sauvegarde.
//
// Restaure les tables exportées dans la base de données.
// Utilise des upsert pour éviter les doublons et préserver l'intégrité.

import type { SupabaseClient } from "@supabase/supabase-js";
import type { ExportComplet, TableExport } from "./exporter";

/** Résultat d'une importation. */
export type ResultatImport = {
  tablesRestaurees: number;
  lignesRestaurees: number;
  erreurs: string[];
};

/**
 * Restaure les données d'un export dans la base de données.
 *
 * Chaque table est restaurée avec un upsert (insert ou update si existe).
 */
export async function restaurerDonnees(
  supabase: SupabaseClient,
  exportData: ExportComplet,
): Promise<ResultatImport> {
  const erreurs: string[] = [];
  let tablesRestaurees = 0;
  let lignesRestaurees = 0;

  for (const table of exportData.tables) {
    try {
      if (table.donnees.length === 0) {
        tablesRestaurees += 1;
        continue;
      }

      // Utilise upsert pour chaque ligne (primary key nécessaire)
      const { error } = await supabase.from(table.nom).upsert(table.donnees, {
        onConflict: "id",
      });

      if (error) {
        erreurs.push(`${table.nom}: ${error.message}`);
        continue;
      }

      tablesRestaurees += 1;
      lignesRestaurees += table.donnees.length;
    } catch (erreur) {
      erreurs.push(`${table.nom}: ${erreur instanceof Error ? erreur.message : String(erreur)}`);
    }
  }

  return {
    tablesRestaurees,
    lignesRestaurees,
    erreurs,
  };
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