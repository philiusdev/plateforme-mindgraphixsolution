// Export des données pour sauvegarde.
//
// Exporte les tables critiques de la plateforme au format JSON pour
// permettre une sauvegarde complète et une restauration ultérieure.

import type { SupabaseClient } from "@supabase/supabase-js";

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

/** Tables à exporter pour une sauvegarde complète. */
const TABLES_SAUVEGARDE = [
  "sites",
  "site_credentials",
  "tenants",
  "agency_settings",
  "agency_services",
  "agency_offers",
  "agency_subscriptions",
  "agency_requests",
  "agency_request_events",
  "agency_request_messages",
  "factures",
  "webhooks_config",
  "users_2fa",
  "jobs",
  "monitoring_metrics",
  "monitoring_alertes",
  "notifications_envoyees",
  "evenements_analytics",
];

/**
 * Exporte toutes les tables configurées au format JSON.
 */
export async function exporterToutesLesDonnees(
  supabase: SupabaseClient,
): Promise<ExportComplet> {
  const id = `export_${Date.now()}`;
  const dateExport = new Date().toISOString();
  const tables: TableExport[] = [];
  let tailleTotale = 0;

  for (const table of TABLES_SAUVEGARDE) {
    try {
      const { data, error } = await supabase.from(table).select("*");

      if (error) {
        console.warn(`[mgs-backup] Impossible d'exporter ${table}: ${error.message}`);
        continue;
      }

      const donnees = data ?? [];
      const taille = JSON.stringify(donnees).length;
      tailleTotale += taille;

      tables.push({
        nom: table,
        nombreLignes: donnees.length,
        donnees,
      });
    } catch {
      // Ignore les tables qui n'existent pas encore
    }
  }

  return {
    id,
    dateExport,
    version: "1.0.0",
    tables,
    tailleOctets: tailleTotale,
  };
}

/**
 * Sérialise un export au format JSON pour stockage.
 */
export function serialiserExport(exportData: ExportComplet): string {
  return JSON.stringify(exportData, null, 2);
}