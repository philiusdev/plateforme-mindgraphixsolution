// Planificateur de jobs récurrents (cron-like).
//
// Permet de déclarer des jobs qui se répètent selon une expression cron ou un
// intervalle fixe. Le planificateur est appelé par une route cron Vercel.

import type { SupabaseClient } from "@supabase/supabase-js";
import { creerJob, type JobCreate, type JobType, type JobPriority } from "./queue";

/** Définition d'un job récurrent. */
export type JobRecurrent = {
  id: string;
  type: JobType;
  payload: Record<string, unknown>;
  priority: JobPriority;
  /** Expression cron (ex: "0 9 * * *") ou intervalle en minutes. */
  cron: string;
  /** Dernière exécution connue. */
  derniereExecution: string | null;
  /** Actif ou désactivé. */
  actif: boolean;
};

/** Registre des jobs récurrents en mémoire. */
const jobsRecurrents = new Map<string, JobRecurrent>();

/**
 * Enregistre un job récurrent.
 */
export function enregistrerJobRecurrent(job: JobRecurrent): void {
  jobsRecurrents.set(job.id, job);
}

/** Supprime un job récurrent. */
export function supprimerJobRecurrent(id: string): void {
  jobsRecurrents.delete(id);
}

/** Retourne tous les jobs récurrents actifs. */
export function listerJobsRecurrentsActifs(): JobRecurrent[] {
  return Array.from(jobsRecurrents.values()).filter((j) => j.actif);
}

/**
 * Vérifie quels jobs récurrents doivent être créés maintenant.
 *
 * Doit être appelé régulièrement (ex: toutes les minutes par un cron).
 * Retourne les jobs créés.
 */
export async function verifierEtCreerJobs(
  supabase: SupabaseClient,
): Promise<{ crees: JobCreate[]; erreurs: string[] }> {
  const maintenant = new Date();
  const crees: JobCreate[] = [];
  const erreurs: string[] = [];

  for (const job of listerJobsRecurrentsActifs()) {
    try {
      const doitExecuter = doitExecuterMaintenant(job, maintenant);
      if (!doitExecuter) continue;

      const { error } = await creerJob(supabase, {
        type: job.type,
        payload: job.payload,
        priority: job.priority,
      });
      if (error) {
        erreurs.push(`${job.id}: ${error}`);
        continue;
      }

      crees.push({
        type: job.type,
        payload: job.payload,
        priority: job.priority,
      });

      // Mettre à jour la dernière exécution.
      job.derniereExecution = maintenant.toISOString();
      jobsRecurrents.set(job.id, job);
    } catch (erreur) {
      erreurs.push(`${job.id}: ${erreur instanceof Error ? erreur.message : String(erreur)}`);
    }
  }

  return { crees, erreurs };
}

/**
 * Détermine si un job récurrent doit être exécuté maintenant.
 *
 * Implémentation simplifiée : supporte les intervalles en minutes et des
 * expressions cron basiques (pattern etoile-slash-N pour chaque N minutes).
 */
function doitExecuterMaintenant(job: JobRecurrent, maintenant: Date): boolean {
  if (!job.actif) return false;

  // Si jamais exécuté, on exécute immédiatement.
  if (!job.derniereExecution) return true;

  const derniere = new Date(job.derniereExecution);
  const diffMinutes = (maintenant.getTime() - derniere.getTime()) / 60_000;

  // Intervalle en minutes (ex: "60" = chaque heure).
  const intervalle = Number(job.cron);
  if (Number.isFinite(intervalle) && intervalle > 0) {
    return diffMinutes >= intervalle;
  }

  // Expression cron simple : "*/N * * * *" → chaque N minutes.
  const match = job.cron.match(/^\/\*\/(\d+) \* \* \* \*$/);
  if (match) {
    const n = Number(match[1]);
    return diffMinutes >= n;
  }

  // Par défaut, on ne sait pas interpréter, on ne fait rien.
  return false;
}

/**
 * Prépare les jobs récurrents par défaut de la plateforme MGS.
 *
 * À appeler au démarrage de l'application.
 */
export function preparerJobsParDefaut(): void {
  enregistrerJobRecurrent({
    id: "backup-quotidien",
    type: "backup.create",
    payload: {},
    priority: "basse",
    cron: "1440", // toutes les 24 heures
    derniereExecution: null,
    actif: true,
  });

  enregistrerJobRecurrent({
    id: "verification-abonnements-expirants",
    type: "notification.push",
    payload: { canal: "email", sujet: "Votre abonnement expire bientôt" },
    priority: "normale",
    cron: "60", // toutes les heures
    derniereExecution: null,
    actif: true,
  });

  enregistrerJobRecurrent({
    id: "relance-factures-impayees",
    type: "email.send",
    payload: { template: "relance_facture" },
    priority: "haute",
    cron: "120", // toutes les 2 heures
    derniereExecution: null,
    actif: true,
  });
}