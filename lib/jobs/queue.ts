// File d'attente de jobs asynchrones pour la plateforme MGS.
//
// Les jobs vivent dans Supabase (table `jobs`) pour survivre aux redemarrages.
// Le worker (`worker.ts`) les prend dans l'ordre de priorite, les execute avec
// retry et les pousse en dead-letter quand les tentatives sont epuisees.
//
// Le type public `Job` est en camelCase, comme le reste de l'application. La
// table, elle, est en snake_case : la conversion se fait ici, a la frontiere,
// une seule fois. C'est ce qui evite les colonnes fantomes (`maxTentatives`,
// `createdAt`) qui ne correspondent a rien en base.

import type { SupabaseClient } from "@supabase/supabase-js";
import { createHash, randomUUID } from "node:crypto";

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
export type JobStatus =
  | "en_attente"
  | "en_cours"
  | "termine"
  | "echec"
  | "planifie"
  | "annule";

/** Priorite d'un job. */
export type JobPriority = "basse" | "normale" | "haute" | "critique";

/** Donnees brutes d'un job avant insertion. */
export type JobCreate = {
  type: JobType;
  payload: Record<string, unknown>;
  priority?: JobPriority;
  disponibleA?: Date;
  maxTentatives?: number;
  meta?: Record<string, unknown>;
  /** Site proprietaire. Absent pour un job global (sauvegarde, rapport). */
  siteId?: string | null;
  /**
   * Cle d'idempotence. Meme cle = meme identifiant de job, donc une deuxieme
   * creation renvoie le job existant au lieu d'en empiler un doublon.
   */
  idempotencyKey?: string;
};

/** Representation d'un job en base, exposee en camelCase. */
export type Job = {
  id: string;
  siteId: string | null;
  type: JobType;
  status: JobStatus;
  priority: JobPriority;
  priorityRang: number;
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

/** Ligne brute telle que PostgREST la renvoie. */
type LigneJob = Record<string, unknown>;

function objet(valeur: unknown): Record<string, unknown> {
  return valeur !== null && typeof valeur === "object" && !Array.isArray(valeur)
    ? (valeur as Record<string, unknown>)
    : {};
}

function nombre(valeur: unknown, defaut: number): number {
  return typeof valeur === "number" && Number.isFinite(valeur) ? valeur : defaut;
}

function texteOuNull(valeur: unknown): string | null {
  return typeof valeur === "string" ? valeur : null;
}

/** Convertit une ligne snake_case en job camelCase. */
export function jobDepuisLigne(ligne: LigneJob): Job {
  return {
    id: String(ligne.id),
    siteId: texteOuNull(ligne.site_id),
    type: ligne.type as JobType,
    status: ligne.status as JobStatus,
    priority: ligne.priority as JobPriority,
    priorityRang: nombre(ligne.priority_rang, 2),
    payload: objet(ligne.payload),
    resultat: ligne.resultat === null || ligne.resultat === undefined ? null : objet(ligne.resultat),
    erreur: texteOuNull(ligne.erreur),
    tentatives: nombre(ligne.tentatives, 0),
    maxTentatives: nombre(ligne.max_tentatives, 5),
    disponibleA: texteOuNull(ligne.disponible_a),
    executeLe: texteOuNull(ligne.execute_le),
    termineLe: texteOuNull(ligne.termine_le),
    createdAt: String(ligne.created_at ?? ""),
    updatedAt: String(ligne.updated_at ?? ""),
    meta: ligne.meta === null || ligne.meta === undefined ? null : objet(ligne.meta),
  };
}

/**
 * Serialise une valeur avec des cles triees.
 *
 * `JSON.stringify` depend de l'ordre d'insertion : les memes donnees metier
 * peuvent produire deux chaines differentes et donc deux cles d'idempotence
 * differentes. Le tri rend la cle stable entre deux appels et deux processus.
 */
export function serialiserStable(valeur: unknown): string {
  if (Array.isArray(valeur)) {
    return `[${valeur.map(serialiserStable).join(",")}]`;
  }
  if (valeur !== null && typeof valeur === "object") {
    const entrees = Object.entries(valeur as Record<string, unknown>)
      .sort(([gauche], [droite]) => gauche.localeCompare(droite));
    return `{${entrees
      .map(([cle, contenu]) => `${JSON.stringify(cle)}:${serialiserStable(contenu)}`)
      .join(",")}}`;
  }
  return JSON.stringify(valeur) ?? "null";
}

/** Genere un identifiant stable quand une cle d'idempotence est fournie. */
function genererJobId(
  type: JobType,
  payloadSerialise: string,
  idempotencyKey?: string,
  siteId?: string | null,
): string {
  const source = idempotencyKey
    ? `${type}:${siteId ?? "global"}:${idempotencyKey}`
    : `${type}:${siteId ?? "global"}:${payloadSerialise}:${Date.now()}:${randomUUID()}`;
  const empreinte = createHash("sha256").update(source).digest("hex");
  return `job_${empreinte.slice(0, 24)}`;
}

const TAILLE_MAX_PAYLOAD = 128 * 1024;

/**
 * Cree un job dans la file d'attente.
 *
 * Un job planifie est stocke en `planifie` avec une date de disponibilite.
 * Un job immediat est stocke en `en_attente` avec `disponible_a = maintenant` :
 * la date n'est jamais NULL, sinon la requete `disponible_a <= now()` ne le
 * verrait pas.
 */
export async function creerJob(
  supabase: SupabaseClient,
  input: JobCreate,
): Promise<{
  job: Job | null;
  error: string | null;
  cree: boolean;
  /** Vrai quand la cle d'idempotence existe deja avec un autre payload. */
  conflit?: boolean;
  /** Vrai quand le payload depasse la limite acceptee. */
  tropVolumineux?: boolean;
}> {
  const payloadSerialise = serialiserStable(input.payload);
  if (Buffer.byteLength(payloadSerialise, "utf8") > TAILLE_MAX_PAYLOAD) {
    return {
      job: null,
      error: "Payload de job trop volumineux (128 Ko maximum).",
      cree: false,
      tropVolumineux: true,
    };
  }

  const maintenant = new Date().toISOString();
  const disponibleA = input.disponibleA?.toISOString() ?? maintenant;
  const planifie =
    input.disponibleA !== undefined && input.disponibleA.getTime() > Date.now();
  const status: JobStatus = planifie ? "planifie" : "en_attente";

  const siteId =
    input.siteId !== undefined
      ? input.siteId
      : typeof input.meta?.siteId === "string"
        ? input.meta.siteId
        : null;
  const empreintePayload = createHash("sha256")
    .update(payloadSerialise)
    .digest("hex");
  const meta = {
    ...(input.meta ?? {}),
    ...(siteId ? { siteId } : {}),
    payloadHash: empreintePayload,
  };

  const id = genererJobId(input.type, payloadSerialise, input.idempotencyKey, siteId);
  const { data, error } = await supabase
    .from("jobs")
    .insert({
      id,
      site_id: siteId,
      type: input.type,
      status,
      priority: input.priority ?? "normale",
      payload: input.payload,
      resultat: null,
      erreur: null,
      tentatives: 0,
      max_tentatives: input.maxTentatives ?? 5,
      disponible_a: disponibleA,
      execute_le: null,
      termine_le: null,
      created_at: maintenant,
      updated_at: maintenant,
      meta,
    })
    .select()
    .single();

  if (error) {
    // Une cle d'idempotence deja vue n'est pas une erreur : le job existe et
    // c'est celui-la que l'appelant veut obtenir.
    if (error.code === "23505") {
      const COLONNES_JOB = "id,site_id,type,status,priority,priority_rang,payload,resultat,erreur,tentatives,max_tentatives,disponible_a,execute_le,termine_le,created_at,updated_at,meta";
      const { data: existant, error: erreurLecture } = await supabase
        .from("jobs")
        .select(COLONNES_JOB)
        .eq("id", id)
        .maybeSingle();
      if (!erreurLecture && existant) {
        const jobExistant = jobDepuisLigne(existant as LigneJob);
        const empreinteExistante =
          typeof jobExistant.meta?.payloadHash === "string"
            ? jobExistant.meta.payloadHash
            : null;
        // Les jobs crees avant l'ajout de l'empreinte n'en ont pas : on les
        // accepte pour ne pas casser une cle d'idempotence deja utilisee.
        if (empreinteExistante !== null && empreinteExistante !== empreintePayload) {
          return {
            job: null,
            error: "Cle d'idempotence deja utilisee avec un payload different.",
            cree: false,
            conflit: true,
          };
        }
        return { job: jobExistant, error: null, cree: false };
      }
    }
    return { job: null, error: error.message, cree: false };
  }
  if (!data) {
    return { job: null, error: "Impossible de creer le job.", cree: false };
  }

  return { job: jobDepuisLigne(data as LigneJob), error: null, cree: true };
}

/**
 * Reprend les jobs bloques en `en_cours` par un worker interrompu.
 *
 * Le bail est de 30 minutes : une fonction serverless ne peut pas executer un
 * job plus de 60 secondes, donc une ligne encore `en_cours` apres ce delai est
 * un worker mort. Les lignes epuisees partent en echec, les autres reviennent
 * en attente immediatement.
 */
export async function recupererJobsBloques(
  supabase: SupabaseClient,
  ageMinutes = 30,
  siteId?: string,
): Promise<{ recuperes: number; error: string | null }> {
  const { data, error } = await supabase.rpc("recuperer_jobs_bloques", {
    p_age_minutes: ageMinutes,
    p_site_id: siteId ?? null,
  });
  if (error) return { recuperes: 0, error: error.message };
  return { recuperes: Number(data ?? 0), error: null };
}

/**
 * Prend le prochain job executable et le marque `en_cours`.
 *
 * L'ordre est celui de `priority_rang` (critique, haute, normale, basse), puis
 * de la date de disponibilite et de creation. La prise est optimiste : on ne
 * met a jour que si le statut et le nombre de tentatives n'ont pas bouge, donc
 * deux workers ne peuvent pas executer le meme job deux fois.
 */
export async function prendreProchainJob(
  supabase: SupabaseClient,
  siteId?: string,
): Promise<{ job: Job | null; error: string | null }> {
  const COLONNES_JOB = "id,site_id,type,status,priority,priority_rang,payload,resultat,erreur,tentatives,max_tentatives,disponible_a,execute_le,termine_le,created_at,updated_at,meta";
  for (let essai = 0; essai < 4; essai += 1) {
    const maintenant = new Date().toISOString();
    let requete = supabase
      .from("jobs")
      .select(COLONNES_JOB)
      .in("status", ["en_attente", "planifie"])
      .lte("disponible_a", maintenant);

    if (siteId) requete = requete.eq("site_id", siteId);

    const { data, error } = await requete
      .order("priority_rang", { ascending: true })
      .order("disponible_a", { ascending: true })
      .order("created_at", { ascending: true })
      .limit(5);

    if (error) return { job: null, error: error.message };
    if (!data || data.length === 0) return { job: null, error: null };

    for (const ligne of data as LigneJob[]) {
      const tentatives = nombre(ligne.tentatives, 0);
      const maxTentatives = nombre(ligne.max_tentatives, 5);
      if (tentatives >= maxTentatives) {
        // Ligne heritee d'un ancien worker : elle ne doit plus tourner, mais
        // elle ne doit pas bloquer la file derriere elle.
        await supabase
          .from("jobs")
          .update({
            status: "echec",
            erreur: "Tentatives deja epuisees.",
            termine_le: maintenant,
            updated_at: maintenant,
          })
          .eq("id", String(ligne.id))
          .in("status", ["en_attente", "planifie"]);
        continue;
      }

      const { data: pris, error: erreurPrise } = await supabase
        .from("jobs")
        .update({
          status: "en_cours",
          execute_le: maintenant,
          tentatives: nombre(ligne.tentatives, 0) + 1,
          updated_at: maintenant,
        })
        .eq("id", String(ligne.id))
        .in("status", ["en_attente", "planifie"])
        .eq("tentatives", nombre(ligne.tentatives, 0))
        .select()
        .maybeSingle();

      if (erreurPrise) return { job: null, error: erreurPrise.message };
      if (pris) return { job: jobDepuisLigne(pris as LigneJob), error: null };
    }
  }

  // Quatre passages ont tous perdu la course : un autre worker a pris les
  // candidats. Ce n'est pas une erreur, la file a simplement avance.
  return { job: null, error: null };
}

/** Marque un job `en_cours` comme termine avec son resultat. */
export async function terminerJob(
  supabase: SupabaseClient,
  jobId: string,
  resultat: Record<string, unknown>,
): Promise<{ ok: boolean; error: string | null }> {
  const maintenant = new Date().toISOString();
  const { data, error } = await supabase
    .from("jobs")
    .update({
      status: "termine",
      resultat,
      erreur: null,
      termine_le: maintenant,
      updated_at: maintenant,
    })
    .eq("id", jobId)
    .eq("status", "en_cours")
    .select("id")
    .maybeSingle();

  if (error) return { ok: false, error: error.message };
  if (!data) return { ok: false, error: "Job introuvable ou deja termine." };
  return { ok: true, error: null };
}

/**
 * Enregistre un echec. Tant que `tentatives < max_tentatives`, le job retourne
 * en `en_attente` avec un backoff exponentiel ; sinon il part en dead-letter.
 *
 * `job.tentatives` est deja le nombre de tentatives effectuees : la prise a
 * incremente le compteur. Cette fonction ne l'incremente donc pas une seconde
 * fois.
 */
export async function echecJob(
  supabase: SupabaseClient,
  job: Job,
  messageErreur: string,
): Promise<{ ok: boolean; error: string | null }> {
  const maintenant = new Date().toISOString();
  const maxAtteinte = job.tentatives >= job.maxTentatives;
  const nouveauStatus: JobStatus = maxAtteinte ? "echec" : "en_attente";
  const backoffMinutes = Math.min(
    24 * 60,
    Math.pow(2, Math.max(0, job.tentatives - 1)),
  );
  const disponibleA = maxAtteinte
    ? null
    : new Date(Date.now() + backoffMinutes * 60_000).toISOString();

  const { data, error } = await supabase
    .from("jobs")
    .update({
      status: nouveauStatus,
      erreur: messageErreur,
      disponible_a: disponibleA,
      termine_le: maxAtteinte ? maintenant : null,
      updated_at: maintenant,
    })
    .eq("id", job.id)
    .eq("status", "en_cours")
    .select("id")
    .maybeSingle();

  if (error) return { ok: false, error: error.message };
  if (!data) return { ok: false, error: "Job introuvable ou plus en cours." };
  return { ok: true, error: null };
}

/** Filtres de lecture de la file. */
export type FiltreJobs = {
  limit?: number;
  status?: JobStatus;
  type?: JobType;
  siteId?: string;
  /** Curseur : ne renvoie que les jobs crees strictement avant cette date. */
  before?: string;
};

/** Liste les jobs, du plus recent au plus ancien. */
export async function listerJobs(
  supabase: SupabaseClient,
  filtre: FiltreJobs = {},
): Promise<{ jobs: Job[]; error: string | null }> {
  const limite = Math.min(Math.max(filtre.limit ?? 100, 1), 200);
  const COLONNES_JOB = "id,site_id,type,status,priority,priority_rang,payload,resultat,erreur,tentatives,max_tentatives,disponible_a,execute_le,termine_le,created_at,updated_at,meta";
  let requete = supabase
    .from("jobs")
    .select(COLONNES_JOB)
    .order("created_at", { ascending: false })
    .limit(limite);

  if (filtre.status) requete = requete.eq("status", filtre.status);
  if (filtre.type) requete = requete.eq("type", filtre.type);
  if (filtre.siteId) requete = requete.eq("site_id", filtre.siteId);
  if (filtre.before) requete = requete.lt("created_at", filtre.before);

  const { data, error } = await requete;
  if (error) return { jobs: [], error: error.message };
  return { jobs: (data ?? []).map((ligne) => jobDepuisLigne(ligne as LigneJob)), error: null };
}

/** Liste les jobs en echec definitif (dead-letter queue). */
export async function listerJobsEchec(
  supabase: SupabaseClient,
  limit = 50,
  siteId?: string,
): Promise<{ jobs: Job[]; error: string | null }> {
  return listerJobs(supabase, { limit, status: "echec", siteId });
}

/**
 * Annule un job encore en attente ou planifie.
 *
 * Un job `en_cours` n'est pas annule : le worker peut deja avoir envoye
 * l'email ou le webhook, et marquer la ligne `annule` donnerait une fausse
 * impression d'arret. On repond alors un conflit et l'appelant peut attendre
 * la fin du job.
 */
export async function annulerJob(
  supabase: SupabaseClient,
  jobId: string,
  siteId?: string,
): Promise<{ ok: boolean; error: string | null; statutActuel: JobStatus | null }> {
  const maintenant = new Date().toISOString();
  let requete = supabase
    .from("jobs")
    .update({
      status: "annule",
      resultat: null,
      erreur: null,
      disponible_a: null,
      termine_le: maintenant,
      updated_at: maintenant,
    })
    .eq("id", jobId)
    .in("status", ["en_attente", "planifie"]);

  if (siteId) requete = requete.eq("site_id", siteId);

  const { data, error } = await requete.select("id").maybeSingle();
  if (error) return { ok: false, error: error.message, statutActuel: null };
  if (data) return { ok: true, error: null, statutActuel: "annule" };

  let lecture = supabase.from("jobs").select("status").eq("id", jobId);
  if (siteId) lecture = lecture.eq("site_id", siteId);
  const { data: existant } = await lecture.maybeSingle();

  if (!existant) {
    return { ok: false, error: "Job introuvable.", statutActuel: null };
  }
  const statut = String(existant.status) as JobStatus;
  return {
    ok: false,
    error: `Annulation impossible : le job est deja ${statut}.`,
    statutActuel: statut,
  };
}

/** Rejoue un job en echec : retour en attente, compteur remis a zero. */
export async function rejouerJobEchec(
  supabase: SupabaseClient,
  jobId: string,
  siteId?: string,
): Promise<{ ok: boolean; error: string | null; statutActuel: JobStatus | null }> {
  const maintenant = new Date().toISOString();
  let requete = supabase
    .from("jobs")
    .update({
      status: "en_attente",
      tentatives: 0,
      resultat: null,
      erreur: null,
      disponible_a: maintenant,
      execute_le: null,
      termine_le: null,
      updated_at: maintenant,
    })
    .eq("id", jobId)
    .eq("status", "echec");

  if (siteId) requete = requete.eq("site_id", siteId);

  const { data, error } = await requete.select("id").maybeSingle();
  if (error) return { ok: false, error: error.message, statutActuel: null };
  if (data) return { ok: true, error: null, statutActuel: "en_attente" };

  let lecture = supabase.from("jobs").select("status").eq("id", jobId);
  if (siteId) lecture = lecture.eq("site_id", siteId);
  const { data: existant } = await lecture.maybeSingle();
  if (!existant) {
    return { ok: false, error: "Job en echec introuvable.", statutActuel: null };
  }
  const statut = String(existant.status) as JobStatus;
  return {
    ok: false,
    error: `Rejeu impossible : le job est ${statut}, pas en echec.`,
    statutActuel: statut,
  };
}
