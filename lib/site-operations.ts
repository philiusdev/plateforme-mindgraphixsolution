/**
 * Machine a etats des operations de cycle de vie des sites.
 *
 * Une ligne par operation dans `public.site_operations` (migration
 * 202611160001) : `steps` porte l'etat de chaque couche (pause, protection,
 * SITE_SUSPENDED, verification par URL, base) et `verification` le tableau
 * par URL produit par la sonde. Une seule operation en cours par site :
 * la contrainte d'unicite `site_operations_en_cours_par_site` refuse la
 * seconde suspension, la route repond 409.
 *
 * `Reprendre` (action `reprendre` de la route) recharge la derniere
 * operation incomplete du site et repart de l'etape fautive ; les etapes
 * deja `succeeded` sont relues pour memoire mais l'implementation reste
 * idempotente (pause/SSO/upsert/redeploy sont tous rejouables).
 */
import { randomUUID } from "node:crypto";

import type { SupabaseClient } from "@supabase/supabase-js";

export type TypeOperation = "archiver" | "restaurer" | "supprimer";
export type StatutOperation = "pending" | "running" | "succeeded" | "failed" | "partial";
export type EtatEtape = "pending" | "running" | "succeeded" | "failed" | "skipped";

export type EtapeOperation = {
  etape: string;
  etat: EtatEtape;
  detail?: string | null;
  debut?: string | null;
  fin?: string | null;
};

export type OperationSite = {
  id: number;
  site_id: string | null;
  type: TypeOperation;
  status: StatutOperation;
  correlation_id: string;
  requested_by: string;
  raison: string | null;
  environnement: string | null;
  snapshot_before: unknown;
  steps: EtapeOperation[];
  verification: unknown;
  created_at: string;
  started_at: string | null;
  finished_at: string | null;
};

function etapesValides(valeur: unknown): EtapeOperation[] {
  if (!Array.isArray(valeur)) return [];
  return valeur.filter(
    (etape): etape is EtapeOperation =>
      typeof etape === "object" && etape !== null && typeof (etape as EtapeOperation).etape === "string",
  );
}

export async function operationEnCours(
  admin: SupabaseClient,
  siteId: string,
): Promise<OperationSite | null> {
  const { data, error } = await admin
    .from("site_operations")
    .select("*")
    .eq("site_id", siteId)
    .in("status", ["pending", "running"])
    .maybeSingle();
  if (error) {
    console.error("[mgs-admin-sites] Lecture de l'operation en cours impossible.", error.message);
    return null;
  }
  return (data as OperationSite | null) ?? null;
}

export async function creerOperation(
  admin: SupabaseClient,
  entree: {
    siteId: string;
    type: TypeOperation;
    requestedBy: string;
    raison?: string | null;
    environnement?: string | null;
    snapshotBefore?: unknown;
  },
): Promise<OperationSite> {
  const maintenant = new Date().toISOString();
  const { data, error } = await admin
    .from("site_operations")
    .insert({
      site_id: entree.siteId,
      type: entree.type,
      status: "running",
      correlation_id: randomUUID(),
      requested_by: entree.requestedBy,
      raison: entree.raison ?? null,
      environnement: entree.environnement ?? null,
      snapshot_before: entree.snapshotBefore ?? null,
      steps: [],
      started_at: maintenant,
    })
    .select("*")
    .single();
  if (error || !data) {
    // Le seul cas attendu ici est la course d'unicité : une autre operation a
    // demarre entre notre verification et notre insert.
    console.error("[mgs-admin-sites] Creation de l'operation impossible.", error?.message);
    throw new Error("Une operation est deja en cours sur ce site.");
  }
  return data as OperationSite;
}

export async function journaliserEtape(
  admin: SupabaseClient,
  operationId: number,
  etape: string,
  etat: EtatEtape,
  detail?: string | null,
): Promise<EtapeOperation[]> {
  const { data: courante, error: erreurLecture } = await admin
    .from("site_operations")
    .select("steps")
    .eq("id", operationId)
    .maybeSingle();
  if (erreurLecture) {
    console.error("[mgs-admin-sites] Lecture des etapes impossible.", erreurLecture.message);
    return [];
  }
  const etapes = etapesValides(courante?.steps);
  const maintenant = new Date().toISOString();
  const index = etapes.findIndex((entree) => entree.etape === etape);
  const precedence = index >= 0 ? etapes[index] : undefined;
  const entree: EtapeOperation = {
    etape,
    etat,
    detail: detail ?? null,
    debut: etat === "running" ? maintenant : precedence?.debut ?? null,
    fin: etat === "running" ? null : maintenant,
  };
  if (index >= 0) etapes[index] = entree;
  else etapes.push(entree);

  const { error: erreurEcriture } = await admin
    .from("site_operations")
    .update({ steps: etapes })
    .eq("id", operationId);
  if (erreurEcriture) {
    console.error("[mgs-admin-sites] Ecriture des etapes impossible.", erreurEcriture.message);
  }
  return etapes;
}

export async function terminerOperation(
  admin: SupabaseClient,
  operationId: number,
  status: StatutOperation,
  verification?: unknown,
): Promise<void> {
  const { error } = await admin
    .from("site_operations")
    .update({
      status,
      verification: verification ?? null,
      finished_at: new Date().toISOString(),
    })
    .eq("id", operationId);
  if (error) {
    console.error("[mgs-admin-sites] Cloture de l'operation impossible.", error.message);
  }
}

export async function derniereOperationIncomplete(
  admin: SupabaseClient,
  siteId: string,
  type?: TypeOperation,
): Promise<OperationSite | null> {
  let requete = admin
    .from("site_operations")
    .select("*")
    .eq("site_id", siteId)
    .in("status", ["pending", "running", "failed", "partial"])
    .order("created_at", { ascending: false })
    .limit(1);
  if (type) requete = requete.eq("type", type);
  const { data, error } = await requete.maybeSingle();
  if (error) {
    console.error("[mgs-admin-sites] Lecture de la derniere operation impossible.", error.message);
    return null;
  }
  return (data as OperationSite | null) ?? null;
}

export async function derniereOperation(
  admin: SupabaseClient,
  siteId: string,
): Promise<OperationSite | null> {
  const { data, error } = await admin
    .from("site_operations")
    .select("*")
    .eq("site_id", siteId)
    .order("created_at", { ascending: false })
    .limit(1)
    .maybeSingle();
  if (error) {
    console.error("[mgs-admin-sites] Lecture de la derniere operation impossible.", error.message);
    return null;
  }
  return (data as OperationSite | null) ?? null;
}
