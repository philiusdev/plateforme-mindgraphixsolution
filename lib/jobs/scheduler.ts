// Planificateur de jobs recurrents (cron-like).
//
// Le registre vit en memoire, mais l'idempotence ne depend pas de la memoire :
// chaque job recurrent recoit une cle de creneau (`job.id:numero-de-creneau`).
// Un redemarrage a froid recalcule le meme creneau et `creerJob` renvoie le job
// deja cree au lieu d'en empiler un doublon.

import type { SupabaseClient } from "@supabase/supabase-js";
import { creerJob, type JobCreate, type JobType, type JobPriority } from "./queue";

/** Definition d'un job recurrent. */
export type JobRecurrent = {
  id: string;
  type: JobType;
  payload: Record<string, unknown>;
  priority: JobPriority;
  /** Intervalle en minutes, ou expression `*\/N * * * *`. */
  cron: string;
  /** Derniere execution connue (information, pas source d'idempotence). */
  derniereExecution: string | null;
  actif: boolean;
};

/** Registre des jobs recurrents en memoire. */
const jobsRecurrents = new Map<string, JobRecurrent>();

/** Enregistre un job recurrent. */
export function enregistrerJobRecurrent(job: JobRecurrent): void {
  jobsRecurrents.set(job.id, job);
}

/** Supprime un job recurrent. */
export function supprimerJobRecurrent(id: string): void {
  jobsRecurrents.delete(id);
}

/** Retourne tous les jobs recurrents actifs. */
export function listerJobsRecurrentsActifs(): JobRecurrent[] {
  return Array.from(jobsRecurrents.values()).filter((job) => job.actif);
}

/**
 * Calcule le creneau courant d'un job recurrent.
 *
 * Retourne une cle stable pendant tout le creneau. Deux appels dans la meme
 * minute (ou la meme journee pour un intervalle de 1440 minutes) produisent la
 * meme cle, donc le meme identifiant de job.
 */
function cleExecution(job: JobRecurrent, maintenant: Date): string | null {
  const intervalle = Number(job.cron);
  if (Number.isFinite(intervalle) && intervalle > 0) {
    const creneau = Math.floor(maintenant.getTime() / (intervalle * 60_000));
    return `${job.id}:${creneau}`;
  }

  const match = job.cron.match(/^\*\/(\d+) \* \* \* \*$/);
  if (match) {
    const minutes = Number(match[1]);
    if (Number.isFinite(minutes) && minutes > 0) {
      const creneau = Math.floor(maintenant.getTime() / (minutes * 60_000));
      return `${job.id}:${creneau}`;
    }
  }

  return null;
}

/**
 * Cree les jobs recurrents dus dans le creneau courant.
 *
 * A appeler apres une requete API ou depuis le cron. Les jobs deja crees pour
 * le creneau sont ignores par la cle d'idempotence.
 */
export async function verifierEtCreerJobs(
  supabase: SupabaseClient,
): Promise<{ crees: JobCreate[]; erreurs: string[] }> {
  const maintenant = new Date();
  const crees: JobCreate[] = [];
  const erreurs: string[] = [];

  // Le registre ne porte que les jobs recurrents par defaut (deux), et leurs
  // cles d'idempotence sont distinctes : les creations partent ensemble. La
  // collecte des resultats se fait dans l'ordre du registre, donc `crees` et
  // `erreurs` sont alimentes comme par la boucle sequentielle.
  const sorties = await Promise.all(
    listerJobsRecurrentsActifs().map(async (job) => {
      const cle = cleExecution(job, maintenant);
      if (!cle) {
        return { job, cle: null as string | null, erreur: null as string | null, cree: false, echec: null as unknown };
      }
      try {
        const { error, cree } = await creerJob(supabase, {
          type: job.type,
          payload: job.payload,
          priority: job.priority,
          idempotencyKey: cle,
          meta: { jobRecurrentId: job.id },
        });
        return { job, cle, erreur: error, cree, echec: null as unknown };
      } catch (echec) {
        return { job, cle, erreur: null as string | null, cree: false, echec };
      }
    }),
  );

  for (const sortie of sorties) {
    if (sortie.cle === null) {
      erreurs.push(`${sortie.job.id}: expression de planification illisible (${sortie.job.cron}).`);
      continue;
    }
    if (sortie.echec) {
      erreurs.push(`${sortie.job.id}: ${sortie.echec instanceof Error ? sortie.echec.message : String(sortie.echec)}`);
      continue;
    }
    if (sortie.erreur) {
      erreurs.push(`${sortie.job.id}: ${sortie.erreur}`);
      continue;
    }
    if (!sortie.cree) continue;

    crees.push({
      type: sortie.job.type,
      payload: sortie.job.payload,
      priority: sortie.job.priority,
      idempotencyKey: sortie.cle,
    });
    sortie.job.derniereExecution = maintenant.toISOString();
    jobsRecurrents.set(sortie.job.id, sortie.job);
  }

  return { crees, erreurs };
}

/**
 * Prepare les jobs recurrents par defaut.
 *
 * Les relances de factures et les alertes d'abonnement ne sont pas des jobs
 * d'envoi sans destinataire : ce sont des regles metier (`lib/workflow/rules`)
 * qui creent leurs propres jobs avec un vrai contenu. Les declarations
 * ci-dessous ne gardent donc que ce qui est reellement executable en l'etat.
 */
export function preparerJobsParDefaut(): void {
  enregistrerJobRecurrent({
    id: "backup-quotidien",
    type: "backup.create",
    payload: { type: "complete" },
    priority: "basse",
    cron: "1440",
    derniereExecution: null,
    actif: true,
  });

  enregistrerJobRecurrent({
    id: "rapport-quotidien",
    type: "report.generate",
    payload: { periode: "24h" },
    priority: "basse",
    cron: "1440",
    derniereExecution: null,
    actif: true,
  });
}
