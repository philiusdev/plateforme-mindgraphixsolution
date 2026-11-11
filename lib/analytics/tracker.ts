// Tracker d'événements analytics métier.
//
// Enregistre les événements importants (création de demande, acceptation de devis,
// paiement, connexion, etc.) pour alimenter les rapports et les tableaux de bord.

import type { SupabaseClient } from "@supabase/supabase-js";

/** Type d'événement analytics. */
export type TypeEvenementAnalytics =
  | "demande_creee"
  | "demande_acceptee"
  | "demande_refusee"
  | "devis_envoye"
  | "paiement_effectue"
  | "facture_impayee"
  | "abonnement_actif"
  | "abonnement_expire"
  | "connexion_site"
  | "deconnexion_site"
  | "webhook_envoye"
  | "job_echec"
  | "erreur_api";

/** Données d'un événement à tracker. */
export type EvenementAnalytics = {
  type: TypeEvenementAnalytics;
  siteId?: string;
  tenantId?: string;
  donnees?: Record<string, unknown>;
};

/**
 * Enregistre un événement analytics en base.
 */
export async function trackerEvenement(
  supabase: SupabaseClient,
  evenement: EvenementAnalytics,
): Promise<{ ok: boolean; error: string | null }> {
  const { error } = await supabase
    .from("evenements_analytics")
    .insert({
      type: evenement.type,
      site_id: evenement.siteId ?? null,
      tenant_id: evenement.tenantId ?? null,
      donnees: evenement.donnees ?? null,
      created_at: new Date().toISOString(),
    });

  if (error) {
    return { ok: false, error: error.message };
  }
  return { ok: true, error: null };
}

/**
 * Récupère les événements analytics pour une période donnée.
 */
export async function lireEvenementsAnalytics(
  supabase: SupabaseClient,
  options: {
    siteId?: string;
    type?: TypeEvenementAnalytics;
    dateDebut?: string;
    dateFin?: string;
    limite?: number;
  },
): Promise<{ evenements: unknown[]; error: string | null }> {
  let req = supabase
    .from("evenements_analytics")
    .select("id,type,site_id,tenant_id,donnees,created_at")
    .order("created_at", { ascending: false });

  if (options.siteId) req = req.eq("site_id", options.siteId);
  if (options.type) req = req.eq("type", options.type);
  if (options.dateDebut) req = req.gte("created_at", options.dateDebut);
  if (options.dateFin) req = req.lte("created_at", options.dateFin);
  if (options.limite) req = req.limit(options.limite);

  const { data, error } = await req;

  if (error) {
    return { evenements: [], error: error.message };
  }
  return { evenements: data ?? [], error: null };
}

/**
 * Compte les événements par type pour une période.
 */
export async function compterEvenementsParType(
  supabase: SupabaseClient,
  options: {
    siteId?: string;
    dateDebut?: string;
    dateFin?: string;
  },
): Promise<{ stats: Record<string, number>; error: string | null }> {
  const { evenements, error } = await lireEvenementsAnalytics(supabase, {
    siteId: options.siteId,
    dateDebut: options.dateDebut,
    dateFin: options.dateFin,
    limite: 10_000,
  });

  if (error) {
    return { stats: {}, error: error };
  }

  const stats: Record<string, number> = {};
  for (const e of evenements as unknown as Array<{ type: string }>) {
    stats[e.type] = (stats[e.type] ?? 0) + 1;
  }

  return { stats, error: null };
}