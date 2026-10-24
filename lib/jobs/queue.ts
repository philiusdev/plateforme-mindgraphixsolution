// File d'attente de jobs asynchrones pour la plateforme MGS.
//
// Les jobs sont stockés en Supabase (table `jobs`) pour survivre aux redémarrages.
// Le worker (`worker.ts`) les exécute en arrière-plan avec retry et dead-letter.

import type { SupabaseClient } from "@supabase/supabase-js";
import { createHash } from "node:crypto";

/** Type d'un job. */
export type JobType =
  | "email.send"
  | "sms.send"
  | "webhook.deliver"
  | "notification.push"
  | "backup.create"
  | "report.generate"
  | "workflow.execute";

/** Statut d'un job. */
export type JobStatus = "en_attente" | "en_cours" | "termine" | "echec" | "planifie";

/** Priorité d'un job. */
export type JobPriority = "basse" | "normale" | "haute" | "critique";

/** Données brutes d'un job avant insertion. */
export type JobCreate = {
  type: JobType;
  payload: Record<string, unknown>;
  priority?: JobPriority;
  disponibleA?: Date;
  maxTentatives?: number;
  meta?: Record<string, unknown>;
};

/** Représentation d'un job en base. */
export type Job = {
  id: string;
  type: JobType;
  status: JobStatus;
  priority: JobPriority;
  payload: Record<string, unknown>;
  resultat: Record<string, unknown> | null;
  erreur: string | null;
  tentatives: number;
  maxTentatives: number;
  disponibleA: string | null;
  executeLe: string | null;
  termineLe: string | null;
  createdAt: string;
  updatedAt: string;
  meta: Record<string, unknown> | null;
};

/** Génère un ID de job unique. */
function genererJobId(type: JobType, payload: Record<string, unknown>): string {
  const empreinte = createHash("sha256")
    .update(`${type}:${JSON.stringify(payload)}:${Date.now()}`)
    .digest("hex");
  return `job_${empreinte.slice(0, 24)}`;
}

/**
 * Crée un job dans la file d'attente.
 *
 * Le job est initialisé en statut `en_attente` (ou `planifie` si `disponibleA` est dans le futur).
 */
export async function creerJob(
  supabase: SupabaseClient,
  input: JobCreate,
): Promise<{ job: Job | null; error: string | null }> {
  const maintenant = new Date().toISOString();
  const id = genererJobId(input.type, input.payload);
  const status: JobStatus = input.disponibleA && input.disponibleA > new Date() ? "planifie" : "en_attente";

  const { data, error } = await supabase
    .from("jobs")
    .insert({
      id,
      type: input.type,
      status,
      priority: input.priority ?? "normale",
      payload: input.payload,
      resultat: null,
      erreur: null,
      tentatives: 0,
      maxTentatives: input.maxTentatives ?? 5,
      disponible_a: input.disponibleA?.toISOString() ?? null,
      execute_le: null,
      termine_le: null,
      created_at: maintenant,
      updated_at: maintenant,
      meta: input.meta ?? null,
    })
    .select()
    .single();

  if (error || !data) {
    return { job: null, error: error?.message ?? "Impossible de créer le job." };
  }

  return { job: data as unknown as Job, error: null };
}

/**
 * Récupère le prochain job exécutable (en_attente, disponible, pas en cours).
 *
 * Les jobs de priorité `critique` et `haute` sont servis en premier.
 */
export async function prendreProchainJob(
  supabase: SupabaseClient,
): Promise<{ job: Job | null; error: string | null }> {
  const maintenant = new Date().toISOString();

  const { data, error } = await supabase
    .from("jobs")
    .select("*")
    .eq("status", "en_attente")
    .lte("disponible_a", maintenant)
    .order("priority", { ascending: true })
    .order("created_at", { ascending: true })
    .limit(1)
    .maybeSingle();

  if (error) {
    return { job: null, error: error.message };
  }
  if (!data) {
    return { job: null, error: null };
  }

  const { data: misAJour, error: updateError } = await supabase
    .from("jobs")
    .update({ status: "en_cours", execute_le: maintenant, updated_at: maintenant })
    .eq("id", data.id)
    .eq("status", "en_attente")
    .select()
    .single();

  if (updateError || !misAJour) {
    return { job: null, error: null };
  }

  return { job: misAJour as unknown as Job, error: null };
}

/**
 * Marque un job comme terminé avec un résultat.
 */
export async function terminerJob(
  supabase: SupabaseClient,
  jobId: string,
  resultat: Record<string, unknown>,
): Promise<{ ok: boolean; error: string | null }> {
  const maintenant = new Date().toISOString();
  const { error } = await supabase
    .from("jobs")
    .update({
      status: "termine",
      resultat,
      termine_le: maintenant,
      updated_at: maintenant,
    })
    .eq("id", jobId)
    .eq("status", "en_cours");

  if (error) {
    return { ok: false, error: error.message };
  }
  return { ok: true, error: null };
}

/**
 * Marque un job en échec. Si le nombre de tentatives est atteint, le job passe
 * en `echec` définitif (dead-letter). Sinon il repasse en `en_attente` avec
 * un délai de backoff exponentiel.
 */
export async function echecJob(
  supabase: SupabaseClient,
  job: Job,
  messageErreur: string,
): Promise<{ ok: boolean; error: string | null }> {
  const maintenant = new Date().toISOString();
  const prochainesTentatives = job.tentatives + 1;
  const maxAtteinte = prochainesTentatives >= job.maxTentatives;

  const nouveauStatus: JobStatus = maxAtteinte ? "echec" : "en_attente";
  const backoffMinutes = Math.pow(2, prochainesTentatives - 1);
  const disponibleA = maxAtteinte
    ? null
    : new Date(Date.now() + backoffMinutes * 60_000).toISOString();

  const { error } = await supabase
    .from("jobs")
    .update({
      status: nouveauStatus,
      erreur: messageErreur,
      tentatives: prochainesTentatives,
      disponible_a: disponibleA,
      termine_le: maxAtteinte ? maintenant : null,
      updated_at: maintenant,
    })
    .eq("id", job.id)
    .eq("status", "en_cours");

  if (error) {
    return { ok: false, error: error.message };
  }
  return { ok: true, error: null };
}

/**
 * Liste les jobs en échec définitif (dead-letter queue) pour inspection.
 */
export async function listerJobsEchec(
  supabase: SupabaseClient,
  limit = 50,
): Promise<{ jobs: Job[]; error: string | null }> {
  const { data, error } = await supabase
    .from("jobs")
    .select("*")
    .eq("status", "echec")
    .order("termine_le", { ascending: false })
    .limit(limit);

  if (error) {
    return { jobs: [], error: error.message };
  }
  return { jobs: (data ?? []) as unknown as Job[], error: null };
}

/**
 * Rejoue un job en échec (remet en en_attente avec tentatives à 0).
 */
export async function rejouerJobEchec(
  supabase: SupabaseClient,
  jobId: string,
): Promise<{ ok: boolean; error: string | null }> {
  const { error } = await supabase
    .from("jobs")
    .update({
      status: "en_attente",
      tentatives: 0,
      erreur: null,
      disponible_a: new Date().toISOString(),
      termine_le: null,
      updated_at: new Date().toISOString(),
    })
    .eq("id", jobId)
    .eq("status", "echec");

  if (error) {
    return { ok: false, error: error.message };
  }
  return { ok: true, error: null };
}