// Planificateur de sauvegardes automatiques.
//
// Une sauvegarde cree une ligne dans `backups` (statut `en_cours`) puis un job
// `backup.create`. Le worker exporte les tables suivies, mesure la taille et
// termine la ligne. La lecture passe par la base : un redemarrage ne fait plus
// disparaitre l'historique.

import { randomUUID } from "node:crypto";

import type { SupabaseClient } from "@supabase/supabase-js";
import { creerJob } from "@/lib/jobs/queue";

/** Statut d'une sauvegarde. */
export type StatutSauvegarde = "en_cours" | "terminee" | "echec";

/** Representation d'une sauvegarde. */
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

/** Ligne brute de la table `backups`. */
type LigneSauvegarde = Record<string, unknown>;

function texteOuNull(valeur: unknown): string | null {
  return typeof valeur === "string" ? valeur : null;
}

function nombreOuNull(valeur: unknown): number | null {
  return typeof valeur === "number" && Number.isFinite(valeur) ? valeur : null;
}

function sauvegardeDepuisLigne(ligne: LigneSauvegarde): Sauvegarde {
  return {
    id: String(ligne.id),
    type: ligne.type === "partielle" ? "partielle" : "complete",
    statut: ligne.statut as StatutSauvegarde,
    tailleOctets: nombreOuNull(ligne.taille_octets),
    chemin: texteOuNull(ligne.chemin),
    erreur: texteOuNull(ligne.erreur),
    createdAt: String(ligne.created_at ?? ""),
    termineeLe: texteOuNull(ligne.terminee_le),
  };
}

/** Registre local, conserve pour les appelants synchrones historiques. */
const sauvegardes = new Map<string, Sauvegarde>();

/** Enregistre une sauvegarde locale (compatibilite). */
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

/** Met a jour une sauvegarde locale (compatibilite). */
export function mettreAJourSauvegarde(
  id: string,
  misesAJour: Partial<Pick<Sauvegarde, "statut" | "tailleOctets" | "chemin" | "erreur" | "termineeLe">>,
): void {
  const sauvegarde = sauvegardes.get(id);
  if (!sauvegarde) return;
  sauvegardes.set(id, { ...sauvegarde, ...misesAJour, updatedAt: new Date().toISOString() });
}

/** Liste les sauvegardes en base, de la plus recente a la plus ancienne. */
export async function listerSauvegardes(
  supabase: SupabaseClient,
  limit = 50,
): Promise<{ sauvegardes: Sauvegarde[]; error: string | null }> {
  const { data, error } = await supabase
    .from("backups")
    .select("id,type,statut,taille_octets,chemin,erreur,created_at,terminee_le,updated_at")
    .order("created_at", { ascending: false })
    .limit(limit);

  if (error) return { sauvegardes: [], error: error.message };
  return {
    sauvegardes: (data ?? []).map((ligne) => sauvegardeDepuisLigne(ligne as LigneSauvegarde)),
    error: null,
  };
}

/**
 * Cree une ligne de sauvegarde puis le job qui l'executera.
 *
 * La ligne existe avant le job : l'API peut la montrer en `en_cours` sans
 * attendre qu'un worker la reprenne.
 */
export async function declencherSauvegarde(
  supabase: SupabaseClient,
  type: "complete" | "partielle" = "complete",
): Promise<{ sauvegardeId: string | null; jobId: string | null; error: string | null }> {
  const id = `backup_${randomUUID()}`;
  const maintenant = new Date().toISOString();

  const { error: erreurInsertion } = await supabase.from("backups").insert({
    id,
    type,
    statut: "en_cours",
    taille_octets: null,
    chemin: null,
    erreur: null,
    created_at: maintenant,
    terminee_le: null,
  });
  if (erreurInsertion) {
    return { sauvegardeId: null, jobId: null, error: erreurInsertion.message };
  }

  const { job, error } = await creerJob(supabase, {
    type: "backup.create",
    payload: { sauvegardeId: id, type },
    priority: "basse",
    maxTentatives: 3,
    idempotencyKey: `backup:${id}`,
    meta: { sauvegardeId: id },
  });

  if (error || !job) {
    await supabase.from("backups").delete().eq("id", id);
    return {
      sauvegardeId: null,
      jobId: null,
      error: error ?? "Impossible de creer le job de sauvegarde.",
    };
  }

  return { sauvegardeId: id, jobId: job.id, error: null };
}

/** Prepare les sauvegardes automatiques par defaut. */
export function preparerSauvegardesParDefaut(): void {
  // Les sauvegardes automatiques sont gerees par le scheduler de jobs
  // (voir lib/jobs/scheduler.ts : job "backup-quotidien").
  console.log("[mgs-backup] Sauvegardes automatiques configurees (quotidien).");
}
