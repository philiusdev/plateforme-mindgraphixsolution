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
    } catch (cause) {
      // Ignore les tables qui n'existent pas encore
      console.warn(`[mgs-backup] Export de la table « ${table} » impossible ; table ignorée (${cause instanceof Error ? cause.name : "erreur inconnue"}).`);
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

/** Portee d'un export declenche depuis une cle de site. */
export type PorteeExportSite = {
  siteId: string;
  tenantId: string;
};

type TablePorteeSite = {
  nom: string;
  colonne: "site_id" | "tenant_id" | "utilisateur_id" | "id";
  source: "siteId" | "tenantId";
};

/**
 * Tables qu'un site peut exporter pour son propre espace.
 *
 * `site_credentials` est volontairement absent : un export ne doit jamais
 * contenir de hash de secret. Les tables globales de la plateforme le sont
 * aussi, faute de colonne de portee fiable.
 */
const TABLES_EXPORT_SITE: readonly TablePorteeSite[] = [
  { nom: "tenants", colonne: "id", source: "tenantId" },
  { nom: "sites", colonne: "tenant_id", source: "tenantId" },
  { nom: "agency_services", colonne: "tenant_id", source: "tenantId" },
  { nom: "agency_requests", colonne: "tenant_id", source: "tenantId" },
  { nom: "agency_request_messages", colonne: "tenant_id", source: "tenantId" },
  { nom: "factures", colonne: "site_id", source: "siteId" },
  { nom: "webhooks_config", colonne: "site_id", source: "siteId" },
  { nom: "users_2fa", colonne: "utilisateur_id", source: "siteId" },
  { nom: "monitoring_alertes", colonne: "site_id", source: "siteId" },
  { nom: "notifications_envoyees", colonne: "site_id", source: "siteId" },
  { nom: "evenements_analytics", colonne: "site_id", source: "siteId" },
];

/**
 * Exporte les donnees du seul espace auquel appartient la cle de site.
 *
 * Chaque table est lue avec un filtre explicite : le client Supabase utilise
 * la cle service_role et ne beneficie donc d'aucune RLS qui limiterait la
 * portee a notre place.
 */
export async function exporterDonneesSite(
  supabase: SupabaseClient,
  portee: PorteeExportSite,
): Promise<ExportComplet> {
  const id = `export_${Date.now()}`;
  const dateExport = new Date().toISOString();
  const tables: TableExport[] = [];
  let tailleTotale = 0;

  for (const config of TABLES_EXPORT_SITE) {
    const valeur = config.source === "siteId" ? portee.siteId : portee.tenantId;
    try {
      const { data, error } = await supabase
        .from(config.nom)
        .select("*")
        .eq(config.colonne, valeur);

      if (error) {
        console.warn(`[mgs-backup] Impossible d'exporter ${config.nom}: ${error.message}`);
        continue;
      }

      const donnees = data ?? [];
      tailleTotale += JSON.stringify(donnees).length;
      tables.push({
        nom: config.nom,
        nombreLignes: donnees.length,
        donnees,
      });
    } catch (cause) {
      // Ignore les tables optionnelles qui n'existent pas encore.
      console.warn(`[mgs-backup] Export de la table « ${config.nom} » impossible ; table ignorée (${cause instanceof Error ? cause.name : "erreur inconnue"}).`);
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