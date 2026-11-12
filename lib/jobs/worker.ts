// Worker de la file de jobs.
//
// `prendreProchainJob` reserve un job en base, `traiterJob` execute le handler
// correspondant, puis `terminerJob` ou `echecJob` ecrit le resultat. Le worker
// ne simule plus les envois : il appelle les handlers de `handlers/` et les
// services reels (sauvegarde, rapport, workflow).

import type { SupabaseClient } from "@supabase/supabase-js";

import { exporterToutesLesDonnees } from "@/lib/backup/exporter";
import { genererRapportActivite } from "@/lib/analytics/reports";
import { executerWorkflow, type Workflow } from "@/lib/workflow/engine";

import {
  echecJob,
  jobDepuisLigne,
  prendreProchainJob,
  recupererJobsBloques,
  terminerJob,
  type Job,
  type JobPriority,
  type JobStatus,
  type JobType,
} from "./queue";
import { envoyerEmail, type EmailJobPayload } from "./handlers/email";
import { envoyerSMS, type SmsJobPayload } from "./handlers/sms";
import { deliverWebhook, type WebhookJobPayload } from "./handlers/webhook";
import {
  diffuserNotification,
  type NotificationJobPayload,
} from "./handlers/notification";

export type { Job, JobPriority, JobStatus, JobType } from "./queue";

/** Configuration du worker. */
export interface WorkerConfig {
  maxConcurrent?: number;
  baseRetryDelay?: number;
  maxRetries?: number;
}

/** Etat local du worker (compteurs de la requete en cours). */
export class WorkerState {
  private static instance: WorkerState;
  private queue: Map<string, Job> = new Map();
  private processing: Set<string> = new Set();
  private config: WorkerConfig;

  private constructor(config: WorkerConfig = {}) {
    this.config = {
      maxConcurrent: 3,
      baseRetryDelay: 5000,
      maxRetries: 5,
      ...config,
    };
  }

  static getInstance(config: WorkerConfig = {}): WorkerState {
    if (!WorkerState.instance) {
      WorkerState.instance = new WorkerState(config);
    }
    return WorkerState.instance;
  }

  getMaxConcurrent(): number { return this.config.maxConcurrent ?? 3; }
  getBaseRetryDelay(): number { return this.config.baseRetryDelay ?? 5000; }
  getMaxRetries(): number { return this.config.maxRetries ?? 5; }
  isProcessing(jobId: string): boolean { return this.processing.has(jobId); }
  setProcessing(jobId: string, value: boolean): void {
    if (value) this.processing.add(jobId);
    else this.processing.delete(jobId);
  }
  addToQueue(job: Job): void { this.queue.set(job.id, job); }
  getFromQueue(jobId: string): Job | undefined { return this.queue.get(jobId); }
  getQueueSize(): number { return this.queue.size; }
  getProcessingCount(): number { return this.processing.size; }
  getPendingCount(): number {
    return Array.from(this.queue.values()).filter((job) => job.status === "en_attente").length;
  }
  getFailedCount(): number {
    return Array.from(this.queue.values()).filter((job) => job.status === "echec").length;
  }
  canExecute(job: Job): boolean {
    return job.tentatives < job.maxTentatives;
  }
  canRetry(job: Job): boolean {
    return job.status === "echec" && job.tentatives < job.maxTentatives;
  }
}

export const workerState = WorkerState.getInstance();

/** Resultat d'un handler avant ecriture en base. */
type ResultatJob = {
  succes: boolean;
  resultat?: Record<string, unknown>;
  erreur?: string;
};

function messageErreur(erreur: unknown, defaut: string): string {
  return erreur instanceof Error ? erreur.message : defaut;
}

/**
 * Execute le handler d'un job deja reserve.
 *
 * Ne touche pas au statut : c'est le role de l'appelant, qui sait si le job a
 * ete pris par ce worker.
 */
export async function traiterJob(
  supabase: SupabaseClient,
  job: Job,
): Promise<ResultatJob> {
  const debut = Date.now();

  try {
    let resultat: Record<string, unknown>;

    switch (job.type) {
      case "email.send": {
        const reponse = await envoyerEmail(
          supabase,
          job.payload as unknown as EmailJobPayload,
        );
        if (!reponse.success) {
          throw new Error(reponse.error ?? "Echec de l'envoi de l'email.");
        }
        resultat = { statut: "envoye", messageId: reponse.messageId };
        break;
      }

      case "sms.send": {
        const reponse = await envoyerSMS(
          supabase,
          job.payload as unknown as SmsJobPayload,
        );
        if (!reponse.success) {
          throw new Error(reponse.error ?? "Echec de l'envoi du SMS.");
        }
        resultat = { statut: "envoye", sid: reponse.sid };
        break;
      }

      case "webhook.deliver": {
        const payload = job.payload as unknown as WebhookJobPayload;
        const reponse = await deliverWebhook(supabase, payload, job.siteId);
        if (!reponse.success) {
          throw new Error(
            reponse.error ?? `Webhook refuse (HTTP ${reponse.status}).`,
          );
        }
        resultat = { statut: "reussi", codeStatut: reponse.status };
        break;
      }

      case "notification.push": {
        const reponse = await diffuserNotification(
          supabase,
          job.payload as unknown as NotificationJobPayload,
          job.siteId,
        );
        if (!reponse.success) {
          throw new Error(reponse.error ?? "Diffusion de notification impossible.");
        }
        resultat = { statut: "envoye", destinataires: reponse.count };
        break;
      }

      case "backup.create":
        resultat = await executerSauvegarde(supabase, job.payload, job.id);
        break;

      case "report.generate":
        resultat = await executerRapport(supabase, job);
        break;

      case "workflow.execute":
        resultat = await executerWorkflowJob(supabase, job);
        break;

      default:
        throw new Error(`Type de job inconnu : ${job.type}`);
    }

    return { succes: true, resultat };
  } catch (erreur) {
    console.error(`[mgs-jobs] Echec du job ${job.id} apres ${Date.now() - debut} ms.`, erreur);
    return { succes: false, erreur: messageErreur(erreur, "Erreur inconnue lors du traitement du job.") };
  }
}

/** Enregistre une sauvegarde en base et exporte les tables suivies. */
async function executerSauvegarde(
  supabase: SupabaseClient,
  payload: Record<string, unknown>,
  jobId: string,
): Promise<Record<string, unknown>> {
  // Un retry doit reprendre la meme ligne `backups`, sinon chaque tentative
  // laisse une sauvegarde orpheline en `en_cours`.
  const id = typeof payload.sauvegardeId === "string"
    ? payload.sauvegardeId
    : `backup_${jobId}`;
  const type = payload.type === "partielle" ? "partielle" : "complete";

  const { error: erreurCreation } = await supabase
    .from("backups")
    .upsert(
      { id, type, statut: "en_cours", taille_octets: null, chemin: null, erreur: null },
      { onConflict: "id" },
    );
  if (erreurCreation) {
    throw new Error(`Impossible de creer la sauvegarde ${id} : ${erreurCreation.message}`);
  }

  try {
    const exportData = await exporterToutesLesDonnees(supabase);
    const taille = new TextEncoder().encode(JSON.stringify(exportData)).length;
    const fin = new Date().toISOString();
    const { error: erreurMiseAJour } = await supabase
      .from("backups")
      .update({
        statut: "terminee",
        taille_octets: taille,
        erreur: null,
        terminee_le: fin,
      })
      .eq("id", id);
    if (erreurMiseAJour) {
      throw new Error(erreurMiseAJour.message);
    }

    return { statut: "terminee", sauvegardeId: id, tailleOctets: taille, tables: exportData.tables.length };
  } catch (erreur) {
    const message = messageErreur(erreur, "Export de sauvegarde impossible.");
    await supabase
      .from("backups")
      .update({
        statut: "echec",
        erreur: message,
        terminee_le: new Date().toISOString(),
      })
      .eq("id", id);
    throw new Error(message);
  }
}

/** Genere un rapport d'activite sur la periode demandee. */
async function executerRapport(
  supabase: SupabaseClient,
  job: Job,
): Promise<Record<string, unknown>> {
  const fin = typeof job.payload.dateFin === "string"
    ? job.payload.dateFin
    : new Date().toISOString();
  const debut = typeof job.payload.dateDebut === "string"
    ? job.payload.dateDebut
    : new Date(Date.now() - 30 * 24 * 60 * 60 * 1000).toISOString();
  // Le rattachement du job prime sur le payload : une boutique ne doit pas
  // demander le rapport d'une autre en changeant `payload.siteId`.
  const siteId = job.siteId
    ?? (typeof job.payload.siteId === "string" ? job.payload.siteId : undefined);

  const { rapport, error } = await genererRapportActivite(supabase, debut, fin, siteId);
  if (error) throw new Error(error);

  return {
    statut: "genere",
    periode: rapport.periode,
    demandes: rapport.demandes.total,
    devis: rapport.devis.envoyes,
    paiements: rapport.paiements.totalMontant,
  };
}

/** Execute un workflow porte par le payload. */
async function executerWorkflowJob(
  supabase: SupabaseClient,
  job: Job,
): Promise<Record<string, unknown>> {
  const workflow = job.payload.workflow as Workflow | undefined;
  if (!workflow || typeof workflow !== "object" || !Array.isArray(workflow.actions)) {
    throw new Error("Workflow absent ou invalide dans le payload.");
  }
  const donnees = job.payload.donnees !== null && typeof job.payload.donnees === "object"
    ? { ...(job.payload.donnees as Record<string, unknown>) }
    : {};

  // Un job rattache a une boutique ne peut pas creer de job pour une autre :
  // le siteId du job prime toujours sur celui du payload.
  if (job.siteId) donnees.siteId = job.siteId;

  const { creees, erreurs } = await executerWorkflow(supabase, workflow, donnees);
  if (erreurs.length > 0) throw new Error(erreurs.join("; "));
  return { statut: "execute", jobsCrees: creees };
}

/**
 * Gere le cycle d'un job precis : executer, marquer en echec ou supprimer.
 *
 * `executer` refuse un job deja pris et un job planifie dont l'echeance n'est
 * pas arrivee. Pour un traitement global, utiliser `executerJobsDisponibles`.
 */
export async function gererCycleJob(
  supabase: SupabaseClient,
  jobId: string,
  action: "executer" | "marquer_echec" | "supprimer",
): Promise<{ job: Job | null; error: string | null }> {
  if (action === "supprimer") {
    const { error } = await supabase.from("jobs").delete().eq("id", jobId);
    return { job: null, error: error?.message ?? null };
  }

  if (action === "marquer_echec") {
    const maintenant = new Date().toISOString();
    const { data, error } = await supabase
      .from("jobs")
      .update({
        status: "echec",
        erreur: "Marque en echec depuis l'API.",
        termine_le: maintenant,
        updated_at: maintenant,
      })
      .eq("id", jobId)
      .select()
      .maybeSingle();
    if (error) return { job: null, error: error.message };
    if (!data) return { job: null, error: "Job introuvable." };
    return { job: jobDepuisLigne(data as Record<string, unknown>), error: null };
  }

  const COLONNES_JOB = "id,site_id,type,status,priority,priority_rang,payload,resultat,erreur,tentatives,max_tentatives,disponible_a,execute_le,termine_le,created_at,updated_at,meta";
  const { data: ligne, error: erreurLecture } = await supabase
    .from("jobs")
    .select(COLONNES_JOB)
    .eq("id", jobId)
    .maybeSingle();
  if (erreurLecture) return { job: null, error: erreurLecture.message };
  if (!ligne) return { job: null, error: "Job introuvable." };

  const job = jobDepuisLigne(ligne as Record<string, unknown>);
  if (job.status !== "en_attente" && job.status !== "planifie") {
    return { job, error: "Job non executable (deja traite ou en cours)." };
  }
  if (job.disponibleA && Date.parse(job.disponibleA) > Date.now()) {
    return { job, error: "Job pas encore disponible." };
  }

  const maintenant = new Date().toISOString();
  const { data: pris, error: erreurPrise } = await supabase
    .from("jobs")
    .update({
      status: "en_cours",
      execute_le: maintenant,
      tentatives: job.tentatives + 1,
      updated_at: maintenant,
    })
    .eq("id", job.id)
    .in("status", ["en_attente", "planifie"])
    .eq("tentatives", job.tentatives)
    .select()
    .maybeSingle();

  if (erreurPrise) return { job, error: erreurPrise.message };
  if (!pris) return { job, error: "Job deja pris par un autre worker." };

  const reserve = jobDepuisLigne(pris as Record<string, unknown>);
  workerState.setProcessing(reserve.id, true);
  try {
    const resultat = await traiterJob(supabase, reserve);
    if (resultat.succes) {
      const fin = await terminerJob(supabase, reserve.id, resultat.resultat ?? {});
      if (!fin.ok) return { job: reserve, error: fin.error };
    } else {
      const echec = await echecJob(
        supabase,
        reserve,
        resultat.erreur ?? "Echec du job.",
      );
      if (!echec.ok) return { job: reserve, error: echec.error };
    }

    const COLONNES_JOB = "id,site_id,type,status,priority,priority_rang,payload,resultat,erreur,tentatives,max_tentatives,disponible_a,execute_le,termine_le,created_at,updated_at,meta";
    const { data: final } = await supabase
      .from("jobs")
      .select(COLONNES_JOB)
      .eq("id", reserve.id)
      .maybeSingle();
    return {
      job: final ? jobDepuisLigne(final as Record<string, unknown>) : reserve,
      error: resultat.succes ? null : resultat.erreur ?? "Echec du job.",
    };
  } finally {
    workerState.setProcessing(reserve.id, false);
  }
}

/** Resume d'une execution de la file. */
export type ResultatExecution = {
  traites: number;
  reussis: number;
  echoues: number;
  details: Array<{ jobId: string; succes: boolean; erreur: string | null }>;
  error: string | null;
};

/**
 * Traite jusqu'a `limite` jobs disponibles, dans l'ordre de priorite.
 *
 * Sans worker separe, cette fonction est appelee apres une requete API
 * (`after`) ou par la route de cron. Le traitement est sequentiel : une
 * fonction serverless n'a pas de pool resident a alimenter.
 */
export async function executerJobsDisponibles(
  supabase: SupabaseClient,
  limite = workerState.getMaxConcurrent(),
  siteId?: string,
  budgetMs = Number.POSITIVE_INFINITY,
): Promise<ResultatExecution> {
  const details: ResultatExecution["details"] = [];
  const debut = Date.now();

  // Un worker coupe laisse son job en `en_cours`. On le recupere avant de
  // prendre de nouveaux jobs, sinon la file se vide par le haut et cette ligne
  // ne revient jamais.
  const recuperation = await recupererJobsBloques(supabase, 30, siteId);
  if (recuperation.error) {
    console.error("[mgs-jobs] Recuperation des jobs bloques impossible.", recuperation.error);
  }

  for (let index = 0; index < limite; index += 1) {
    if (Date.now() - debut >= budgetMs) break;

    const { job, error } = await prendreProchainJob(supabase, siteId);
    if (error) {
      return {
        traites: details.length,
        reussis: details.filter((d) => d.succes).length,
        echoues: details.filter((d) => !d.succes).length,
        details,
        error,
      };
    }
    if (!job) break;

    workerState.setProcessing(job.id, true);
    try {
      const resultat = await traiterJob(supabase, job);
      if (resultat.succes) {
        const fin = await terminerJob(supabase, job.id, resultat.resultat ?? {});
        details.push({
          jobId: job.id,
          succes: fin.ok,
          erreur: fin.error,
        });
      } else {
        const echec = await echecJob(
          supabase,
          job,
          resultat.erreur ?? "Echec du job.",
        );
        details.push({
          jobId: job.id,
          succes: false,
          erreur: echec.ok ? resultat.erreur ?? "Echec du job." : echec.error,
        });
      }
    } finally {
      workerState.setProcessing(job.id, false);
    }
  }

  return {
    traites: details.length,
    reussis: details.filter((d) => d.succes).length,
    echoues: details.filter((d) => !d.succes).length,
    details,
    error: null,
  };
}
