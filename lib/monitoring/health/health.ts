import type { SupabaseClient } from "@supabase/supabase-js";
import { workerState } from "@/lib/jobs/worker";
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

  // 2. File d'attente des jobs (WorkerState)
  let jobsStatut: "ok" | "degrade" | "panne" = "ok";
  let jobsMessage: string | undefined;
  try {
    const maxConcurrent = workerState.getMaxConcurrent();
    const enCours = workerState.getProcessingCount();
    const echecTotal = workerState.getFailedCount();

    if (enCours > maxConcurrent * 0.8) {
      jobsStatut = "degrade";
      jobsMessage = `Taux d'occupation élevé : ${enCours}/${maxConcurrent} jobs en cours.`;
    }
    if (echecTotal > 50) {
      if (!jobsMessage) jobsMessage = "";
      jobsMessage += `${echecTotal} jobs en échec total. `;
    }
  } catch {
    jobsStatut = "panne";
    jobsMessage = "Worker inaccessible.";
  }
  composants.push({
    nom: "file_attente_jobs",
    statut: jobsStatut,
    message: jobsMessage,
    derniereVerification: maintenant,
    détails: {
      enCours: workerState.getProcessingCount(),
      maxConcurrent: workerState.getMaxConcurrent(),
      echecTotal: workerState.getFailedCount(),
    },
  });

  // 3. Webhooks sortants
  let webhooksStatut: "ok" | "degrade" | "panne" = "ok";
  let webhooksMessage: string | undefined;
  try {
    const webhooks = await listerWebhooksActifs(supabase, 50);
    const webhooksList = webhooks as any[];
    const actifsCount = webhooksList.filter((w: any) => w.statut === "actif").length;
    const totalCount = webhooksList.length;

    // Mise à jour du composant existant
    const index = composants.findIndex((c) => c.nom === "webhooks_sortants");
    if (index !== -1) {
      composants[index].détails = {
        actifs: actifsCount,
        total: totalCount,
      };
    }

    if (actifsCount === 0) {
      webhooksStatut = "degrade";
      webhooksMessage = "Aucun webhook actif configuré.";
    } else {
      webhooksMessage = `${actifsCount} webhook(s) actif(s) sur ${totalCount} total.`;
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
      actifs: 0,
      total: 0,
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
      jobs_en_cours: workerState.getProcessingCount(),
      jobs_echec_totaux: workerState.getFailedCount(),
      webhooks_actifs: 0,
      webhooks_en_attente: 0,
    } as SanteGlobalePhase2["metrics"],
  };
}