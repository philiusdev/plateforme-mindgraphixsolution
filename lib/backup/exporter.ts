// Export des donnees pour sauvegarde : retire de la console.
//
// Les sauvegardes reelles sont produites sur le VPS
// (`infra/scripts/backup.sh`). Les fonctions qui lisaient les tables en
// base levent un refus explicite au lieu de produire un export vide
// presente comme reussi. Seules les formes de donnees et la serialisation
// pure restent, pour les appelants qui manipulent un export deja produit.

/** Données exportées d'une table. */
export type TableExport = {
  nom: string;
  nombreLignes: number;
  donnees: unknown[];
};

/** Résultat d'un export complet. */
export type ExportComplet = {
  id: string;
  dateExport: string;
  version: string;
  tables: TableExport[];
  tailleOctets: number;
};

/** Portee d'un export declenche depuis une cle de site. */
export type PorteeExportSite = {
  siteId: string;
  tenantId: string;
};

const EXPORT_RETIRE =
  "SAUVEGARDES_V1_RETIREE: les sauvegardes de la console sont arrêtées ; les sauvegardes réelles sont produites par infra/scripts/backup.sh sur le VPS.";

/**
 * Exporte toutes les tables configurees : refuse, la lecture en base est
 * retiree. Le premier parametre est conserve pour les appelants historiques.
 */
export async function exporterToutesLesDonnees(
  _client: unknown,
): Promise<ExportComplet> {
  void _client;
  throw new Error(EXPORT_RETIRE);
}

/**
 * Exporte les donnees d'un seul espace : refuse, meme decision que ci-dessus.
 * Aucune table n'est lue pour un identifiant de site ou d'espace.
 */
export async function exporterDonneesSite(
  _client: unknown,
  _portee: PorteeExportSite,
): Promise<ExportComplet> {
  void _client;
  void _portee;
  throw new Error(EXPORT_RETIRE);
}

/**
 * Sérialise un export au format JSON pour stockage.
 */
export function serialiserExport(exportData: ExportComplet): string {
  return JSON.stringify(exportData, null, 2);
}
