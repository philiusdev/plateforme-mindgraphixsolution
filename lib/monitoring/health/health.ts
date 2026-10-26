import type { SupabaseClient } from "@supabase/supabase-js";
import { listerWebhooksActifs } from "@/lib/webhooks";
import { type SanteComposant, type SanteGlobale } from "@/lib/monitoring/health-check";

/** Statut de santé d'un composant étendu (Phase 2). */
export type SanteComposantPhase2 = {
  nom: string;
  statut: "ok" | "degrade" | "panne";
  message?: string;
  derniereVerification?: string;
  détails?: Record<string, unknown>;
};

/** Résultat santé étendu incluant les métriques Phase 1. */
export type SanteGlobalePhase2 = SanteGlobale & {
  composants: SanteComposantPhase2[];
  metrics: {
    jobs_en_cours: number;
    jobs_echec_totaux: number;
    webhooks_actifs: number;
    webhooks_en_attente: number;
  };
};

/** Vérifie la santé globale étendue de la plateforme (Phase 2).
 *  Inclut les vérifications DB, Worker, et Webhooks.
 */
export async function verifierSanteGlobalePhase2(
  supabase: SupabaseClient
): Promise<SanteGlobalePhase2> {
  const maintenant = new Date().toISOString();
  const composants: SanteComposantPhase2[] = [];

  // 1. Base de données
  let dbStatut: "ok" | "degrade" | "panne" = "ok";
  let dbMessage: string | undefined;
  try {
    const { error } = await supabase.from("sites").select("id").limit(1);
    if (error) {
      dbStatut = "panne";
      dbMessage = error.message;
    }
  } catch {
    dbStatut = "panne";
    dbMessage = "Connexion base impossible.";
  }
  composants.push({
    nom: "base_de_donnees",
    statut: dbStatut,
    message: dbMessage,
    derniereVerification: maintenant,
  });

  // 2. File d'attente des jobs (lue en base, pas dans la memoire du worker :
  // une fonction serverless n'a pas de memoire partagee entre les appels).
  let jobsStatut: "ok" | "degrade" | "panne" = "ok";
  let jobsMessage: string | undefined;
  let jobsEnCours = 0;
  let jobsEchec = 0;
  let jobsEnAttente = 0;
  try {
    const [enCours, echec, enAttente] = await Promise.all([
      supabase.from("jobs").select("id", { count: "exact", head: true }).eq("status", "en_cours"),
      supabase.from("jobs").select("id", { count: "exact", head: true }).eq("status", "echec"),
      supabase.from("jobs").select("id", { count: "exact", head: true }).in("status", ["en_attente", "planifie"]),
    ]);
    if (enCours.error || echec.error || enAttente.error) {
      throw new Error((enCours.error ?? echec.error ?? enAttente.error)?.message);
    }
    jobsEnCours = enCours.count ?? 0;
    jobsEchec = echec.count ?? 0;
    jobsEnAttente = enAttente.count ?? 0;

    if (jobsEchec > 50) {
      jobsStatut = "degrade";
      jobsMessage = `${jobsEchec} jobs en échec en attente de reprise.`;
    }
  } catch {
    jobsStatut = "panne";
    jobsMessage = "Table jobs inaccessible.";
  }
  composants.push({
    nom: "file_attente_jobs",
    statut: jobsStatut,
    message: jobsMessage,
    derniereVerification: maintenant,
    détails: {
      enCours: jobsEnCours,
      echecTotal: jobsEchec,
      enAttente: jobsEnAttente,
    },
  });

  // 3. Webhooks sortants
  let webhooksStatut: "ok" | "degrade" | "panne" = "ok";
  let webhooksMessage: string | undefined;
  let webhooksActifs = 0;
  let webhooksTotal = 0;
  try {
    const webhooks = await listerWebhooksActifs(supabase, 50);
    const webhooksList = webhooks as Array<{ statut?: string }>;
    webhooksActifs = webhooksList.filter((webhook) => webhook.statut === "actif").length;
    webhooksTotal = webhooksList.length;

    if (webhooksActifs === 0) {
      webhooksStatut = "degrade";
      webhooksMessage = "Aucun webhook actif configuré.";
    } else {
      webhooksMessage = `${webhooksActifs} webhook(s) actif(s) sur ${webhooksTotal} total.`;
    }
  } catch {
    webhooksStatut = "panne";
    webhooksMessage = "Impossible de lister les webhooks.";
  }
  composants.push({
    nom: "webhooks_sortants",
    statut: webhooksStatut,
    message: webhooksMessage,
    derniereVerification: maintenant,
    détails: {
      actifs: webhooksActifs,
      total: webhooksTotal,
    },
  });

  // Calcul du statut global
  const enPanne = composants.filter((c) => c.statut === "panne").length;
  const enDegrade = composants.filter((c) => c.statut === "degrade").length;
  let statutGlobal: "ok" | "degrade" | "panne" = "ok";
  if (enPanne > 0) statutGlobal = "panne";
  else if (enDegrade > 0) statutGlobal = "degrade";

  // Taux de réussite global
  const tauxReussiteGlobal =
    composants.length === 0
      ? 100
      : Math.round(((composants.length - enPanne) / composants.length) * 100);

  return {
    statut: statutGlobal,
    timestamp: maintenant,
    composants,
    resume: {
      totalComposants: composants.length,
      composantsEnPanne: enPanne,
      tauxReussiteGlobal,
    },
    metrics: {
      jobs_en_cours: jobsEnCours,
      jobs_echec_totaux: jobsEchec,
      webhooks_actifs: webhooksActifs,
      webhooks_en_attente: 0,
    },
  };
}