/** États possibles d'un job. */
export type JobStatus = "en_attente" | "en_cours" | "termine" | "echec" | "planifie";

/** Types de jobs supportés. */
export type JobType =
  | "email.send"
  | "sms.send"
  | "webhook.deliver"
  | "notification.push"
  | "backup.create"
  | "report.generate"
  | "workflow.execute";

/** Priorité d'un job. */
export type JobPriority = "basse" | "normale" | "haute" | "critique";

/** Configuration du worker. */
export interface WorkerConfig {
  maxConcurrent?: number;
  baseRetryDelay?: number;
  maxRetries?: number;
}

/** État interne du worker (singleton). */
export class WorkerState {
  private static instance: WorkerState;
  private queue: Map<string, any> = new Map();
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
  addToQueue(job: any): void { this.queue.set(job.id, job); }
  getFromQueue(jobId: string): any | undefined { return this.queue.get(jobId); }
  getQueueSize(): number { return this.queue.size; }
  getProcessingCount(): number { return this.processing.size; }
  getPendingCount(): number {
    return Array.from(this.queue.values()).filter((j: any) => j.status === "en_attente").length;
  }
  getFailedCount(): number {
    return Array.from(this.queue.values()).filter((j: any) => j.status === "echec").length;
  }
  canExecute(job: any): boolean {
    if (job.status !== "en_attente") return false;
    if (job.tentatives >= (job.maxTentatives ?? 5)) return false;
    return true;
  }
  canRetry(job: any): boolean {
    return job.status === "echec" && job.tentatives < (job.maxTentatives ?? 5);
  }
}

export const workerState = WorkerState.getInstance();
/**
 * Traite un job unique en arrière-plan.
 * Retourne { succes, resultat, erreur }.
 */
export async function traiterJob(job: any): Promise<{
  succes: boolean;
  resultat?: Record<string, unknown>;
  erreur?: string;
}> {
  const start = Date.now();
  const type = job.type;
  const payload = job.payload;

  try {
    let resultat: Record<string, unknown> | null = null;

    switch (type) {
      case "email.send":
        resultat = await envoyerEmail(payload as any);
        break;
      case "sms.send":
        resultat = await envoyerSMS(payload as any);
        break;
      case "webhook.deliver":
        resultat = await executerWebhook(payload as any);
        break;
      case "notification.push":
        resultat = await notifierPush(payload as any);
        break;
      case "backup.create":
        resultat = await declencherBackup(payload as any);
        break;
      case "report.generate":
        resultat = await genererReport(payload as any);
        break;
      case "workflow.execute":
        resultat = await executerWorkflow(payload as any);
        break;
      default:
        throw new Error(`Type de job inconnu : ${type}`);
    }

    const duration = Date.now() - start;
    return { succes: true, resultat, erreur: undefined };
  } catch (err: any) {
    const duration = Date.now() - start;
    const errorMsg = err.message || "Erreur inconnue lors du traitement du job";
    console.error(`❌ Erreur job after ${duration}ms:`, err);
    return { succes: false, erreur: errorMsg };
  }
}

/**
 * Gère le cycle de vie d'un job : mise à jour DB + retry + dead letter.
 */
export async function gererCycleJob(
  supabase: any,
  jobId: string,
  action: "executer" | "marquer_echec" | "supprimer"
): Promise<{
  job: any | null;
  error: string | null;
}> {
  switch (action) {
    case "executer": {
      const { data, error } = await supabase
        .from("jobs")
        .select("*")
        .eq("id", jobId)
        .single();

      if (error || !data) return { job: null, error: "Job introuvable" };

      const job: any = data;

      if (!workerState.canExecute(job)) {
        return { job, error: "Job non exécutable (déjà traité ou max tentative atteinte)" };
      }

      // Marquer comme en cours
      await supabase
        .from("jobs")
        .update({ status: "en_cours", tentatives: job.tentatives + 1 })
        .eq("id", jobId);

      // Traiter le job
      const result = await traiterJob(job);

      // Mettre à jour le statut final
      const nouveauStatut: "termine" | "echec" = result.succes ? "termine" : "echec";

      await supabase
        .from("jobs")
        .update({
          status: nouveauStatut,
          resultat: result.resultat,
          erreur: result.erreur,
          updatedAt: new Date().toISOString(),
        })
        .eq("id", jobId);

      return { job, error: null };
    }

    case "marquer_echec": {
      await supabase
        .from("jobs")
        .update({ status: "echec", erre: "Marked as failed via API", updatedAt: new Date().toISOString() })
        .eq("id", jobId);
      const { data } = await supabase.from("jobs").select("*").eq("id", jobId).single();
      return { job: data, error: null };
    }

    case "supprimer": {
      await supabase.from("jobs").delete().eq("id", jobId);
      return { job: null, error: null };
    }
  }
}

/** Handlers spécifiques */

/** Envoi email - simulation + logique basique */
async function envoyerEmail(payload: { to: string; subject: string; html: string; text?: string }): Promise<Record<string, unknown>> {
  console.log(`📧 Simulation envoi email vers ${payload.to}`);
  console.log(`   Sujet: ${payload.subject}`);
  return { statut: "envoyé", messageId: `msg_${Date.now()}`, envoyéLe: new Date().toISOString() };
}

/** Envoi SMS - simulation */
async function envoyerSMS(payload: { to: string; message: string }): Promise<Record<string, unknown>> {
  console.log(`📱 Simulation envoi SMS vers ${payload.to}`);
  return { statut: "envoyé", sid: `SM_${Date.now()}`, envoyéLe: new Date().toISOString() };
}

/** Exécution webhook - simulation */
async function executerWebhook(payload: { url: string; method: string; body: Record<string, unknown> }): Promise<Record<string, unknown>> {
  const { url, method, body } = payload;
  console.log(`🔗 Simulation webhook ${method} vers ${url}`);
  return { statut: "reussi", codeStatut: 200, réponduLe: new Date().toISOString() };
}

/** Notification push */
async function notifierPush(payload: Record<string, unknown>): Promise<Record<string, unknown>> {
  console.log(`🔔 Simulation notification push`, payload);
  return { statut: "envoyé", destination: "tous les sites connectés" };
}

/** Déclenchement sauvegarde */
async function declencherBackup(payload: Record<string, unknown>): Promise<Record<string, unknown>> {
  console.log(`💾 Simulation sauvegarde`, payload);
  return { statut: "déclenché", backupId: `bk_${Date.now()}` };
}

/** Génération report */
async function genererReport(payload: Record<string, unknown>): Promise<Record<string, unknown>> {
  console.log(`📊 Simulation génération report`, payload);
  return { statut: "généré", reportId: `rp_${Date.now()}` };
}

/** Exécution workflow */
async function executerWorkflow(payload: Record<string, unknown>): Promise<Record<string, unknown>> {
  console.log(`⚙️ Simulation exécution workflow`, payload);
  return { statut: "exécuté", workflowId: `wf_${Date.now()}` };
}
