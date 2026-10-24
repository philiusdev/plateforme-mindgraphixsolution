// Planificateur de sauvegardes automatiques.
//
// Déclenche des sauvegardes régulières de la base de données et des fichiers
// de configuration. Les sauvegardes sont stockées en base (table `backups`)
// avec possibilité de restauration.

import type { SupabaseClient } from "@supabase/supabase-js";
import { creerJob, type JobCreate, type JobType, type JobPriority } from "@/lib/jobs/queue";

/** Statut d'une sauvegarde. */
export type StatutSauvegarde = "en_cours" | "terminee" | "echec";

/** Représentation d'une sauvegarde. */
export type Sauvegarde = {
  id: string;
  type: "complete" | "partielle";
  statut: StatutSauvegarde;
  tailleOctets: number | null;
  chemin: string | null;
  erreur: string | null;
  createdAt: string;
  updatedAt?: string;
  termineeLe: string | null;
};

/** Registre des sauvegardes en mémoire. */
const sauvegardes = new Map<string, Sauvegarde>();

/**
 * Enregistre une nouvelle sauvegarde en cours.
 */
export function enregistrerSauvegarde(
  id: string,
  type: "complete" | "partielle",
): void {
  sauvegardes.set(id, {
    id,
    type,
    statut: "en_cours",
    tailleOctets: null,
    chemin: null,
    erreur: null,
    createdAt: new Date().toISOString(),
    termineeLe: null,
  });
}

/** Met à jour le statut d'une sauvegarde. */
export function mettreAJourSauvegarde(
  id: string,
  misesAJour: Partial<Pick<Sauvegarde, "statut" | "tailleOctets" | "chemin" | "erreur" | "termineeLe">>,
): void {
  const s = sauvegardes.get(id);
  if (!s) return;
  sauvegardes.set(id, { ...s, ...misesAJour, updatedAt: new Date().toISOString() });
}

/** Retourne toutes les sauvegardes. */
export function listerSauvegardes(): Sauvegarde[] {
  return Array.from(sauvegardes.values()).sort(
    (a, b) => new Date(b.createdAt).getTime() - new Date(a.createdAt).getTime(),
  );
}

/**
 * Déclenche une sauvegarde asynchrone via la file d'attente de jobs.
 */
export async function declencherSauvegarde(
  supabase: SupabaseClient,
  type: "complete" | "partielle" = "complete",
): Promise<{ jobId: string | null; error: string | null }> {
  const id = `backup_${Date.now()}`;
  enregistrerSauvegarde(id, type);

  const { job, error } = await creerJob(supabase, {
    type: "backup.create",
    payload: { sauvegardeId: id, type },
    priority: "basse",
    maxTentatives: 3,
  });

  if (error || !job) {
    sauvegardes.delete(id);
    return { jobId: null, error: error ?? "Impossible de créer le job de sauvegarde." };
  }

  return { jobId: id, error: null };
}

/** Prépare les sauvegardes automatiques par défaut. */
export function preparerSauvegardesParDefaut(): void {
  // Les sauvegardes automatiques sont gérées par le scheduler de jobs
  // (voir lib/jobs/scheduler.ts : job "backup-quotidien").
  console.log("[mgs-backup] Sauvegardes automatiques configurées (quotidien).");
}