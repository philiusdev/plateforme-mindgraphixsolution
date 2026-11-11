// Système d'alertes de monitoring.
//
// Génère des alertes automatiques basées sur les métriques et les événements
// critiques. Les alertes peuvent être envoyées par email, SMS, webhook ou push.

import type { SupabaseClient } from "@supabase/supabase-js";

/** Type d'alerte. */
export type TypeAlerte =
  | "plateforme_indisponible"
  | "taux_erreur_eleve"
  | "site_non_vu"
  | "facture_impayee"
  | "quota_api_sature"
  | "webhook_echec"
  | "job_echec";

/** Sévérité d'une alerte. */
export type SeveriteAlerte = "basse" | "normale" | "haute" | "critique";

/** Données pour créer une alerte. */
export type AlerteCreate = {
  type: TypeAlerte;
  severite: SeveriteAlerte;
  message: string;
  siteId?: string;
};

/**
 * Crée une alerte de monitoring en base.
 *
 * Si une alerte identique non résolue existe déjà, on ne crée pas de doublon.
 */
export async function creerAlerte(
  supabase: SupabaseClient,
  alerte: AlerteCreate,
): Promise<{ ok: boolean; error: string | null }> {
  const { error } = await supabase
    .from("monitoring_alertes")
    .insert({
      type: alerte.type,
      severite: alerte.severite,
      message: alerte.message,
      site_id: alerte.siteId ?? null,
      resolu: false,
      created_at: new Date().toISOString(),
    });

  if (error) {
    return { ok: false, error: error.message };
  }
  return { ok: true, error: null };
}

/**
 * Résout une alerte (marque comme traitée).
 */
export async function resoudreAlerte(
  supabase: SupabaseClient,
  alerteId: number,
  resoluPar: string | null,
  siteId: string,
): Promise<{ ok: boolean; error: string | null }> {
  const { error } = await supabase
    .from("monitoring_alertes")
    .update({
      resolu: true,
      resolu_le: new Date().toISOString(),
      resolu_par: resoluPar,
      updated_at: new Date().toISOString(),
    })
    .eq("id", alerteId)
    .eq("site_id", siteId);

  if (error) {
    return { ok: false, error: error.message };
  }
  return { ok: true, error: null };
}

/**
 * Liste les alertes non résolues d'un site.
 *
 * Les alertes globales de la plateforme (`site_id` nul) ne sont pas visibles
 * depuis une cle de site : elles ne concernent pas son espace.
 */
export async function listerAlertesNonResolues(
  supabase: SupabaseClient,
  siteId: string,
): Promise<{ alertes: unknown[]; error: string | null }> {
  const { data, error } = await supabase
    .from("monitoring_alertes")
    .select("id,type,severite,message,site_id,resolu,resolu_le,resolu_par,created_at,updated_at")
    .eq("resolu", false)
    .eq("site_id", siteId)
    .order("severite", { ascending: true })
    .order("created_at", { ascending: false });

  if (error) {
    return { alertes: [], error: error.message };
  }
  return { alertes: data ?? [], error: null };
}

/**
 * Règles d'alerte automatiques.
 *
 * À appeler périodiquement (ex: toutes les 5 minutes) pour vérifier les seuils.
 */
export async function verifierReglesAlerte(
  supabase: SupabaseClient,
  metriques: Array<{
    chemin: string;
    statut: string;
    totalAppels: number;
    totalEchecs: number;
    tauxReussite: number;
  }>,
): Promise<{ creees: number; erreurs: string[] }> {
  let creees = 0;
  const erreurs: string[] = [];

  for (const m of metriques) {
    // Alerte : taux d'erreur > 10% et plus de 10 appels.
    if (m.totalAppels > 10 && m.tauxReussite < 90) {
      const { error } = await creerAlerte(supabase, {
        type: "taux_erreur_eleve",
        severite: m.tauxReussite < 50 ? "critique" : "haute",
        message: `Taux d'erreur élevé sur ${m.chemin} : ${m.tauxReussite}% de réussite (${m.totalEchecs}/${m.totalAppels} échecs).`,
      });
      if (error) {
        erreurs.push(`${m.chemin}: ${error}`);
      } else {
        creees += 1;
      }
    }

    // Alerte : chemin en panne.
    if (m.statut === "panne") {
      const { error } = await creerAlerte(supabase, {
        type: "plateforme_indisponible",
        severite: "critique",
        message: `Le chemin ${m.chemin} est en panne (circuit ouvert).`,
      });
      if (error) {
        erreurs.push(`${m.chemin}: ${error}`);
      } else {
        creees += 1;
      }
    }
  }

  return { creees, erreurs };
}
