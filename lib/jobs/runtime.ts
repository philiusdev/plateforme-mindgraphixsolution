// Entretien de la file de jobs.
//
// Deux points d'entree : une requete API (apres la reponse, via `after`, bornee
// au site appelant) et le cron (toute la plateforme). Les deux passent ici pour
// que la creation des jobs recurrents et leur execution ne divergent pas.

import type { SupabaseClient } from "@supabase/supabase-js";

import { preparerWorkflowsParDefaut } from "@/lib/workflow/engine";
import {
  verifierAbonnementsExpirants,
  verifierFacturesImpayees,
} from "@/lib/workflow/rules";

import { preparerJobsParDefaut, verifierEtCreerJobs } from "./scheduler";
import { executerJobsDisponibles, type ResultatExecution } from "./worker";

/** Cree les jobs recurrents dus puis execute ce qui est disponible. */
export async function entretenirFile(
  supabase: SupabaseClient,
  options: {
    executer?: boolean;
    siteId?: string;
    limite?: number;
    budgetMs?: number;
  } = {},
): Promise<{
  recurrentsCrees: number;
  erreurs: string[];
  execution: ResultatExecution | null;
}> {
  // Une requete de boutique ne cree ni ne traite les jobs globaux : elle ne
  // voit que sa propre file. Le cron, lui, entretient toute la plateforme.
  const recurrents = options.siteId
    ? { crees: [], erreurs: [] }
    : await (async () => {
        preparerJobsParDefaut();
        return verifierEtCreerJobs(supabase);
      })();

  const execution = options.executer === false
    ? null
    : await executerJobsDisponibles(
        supabase,
        options.limite,
        options.siteId,
        options.budgetMs,
      );

  return {
    recurrentsCrees: recurrents.crees.length,
    erreurs: recurrents.erreurs,
    execution,
  };
}

/**
 * Declenche les workflows metier (factures impayees, abonnements expirants).
 *
 * Appele par le cron, pas a chaque requete : ces lectures parcourent des
 * tables metier et n'ont pas a se reproduire a chaque ouverture du tableau de
 * bord. Les jobs crees sont idempotents par facture ou abonnement.
 */
export async function verifierReglesMetier(
  supabase: SupabaseClient,
): Promise<{ erreurs: string[] }> {
  preparerWorkflowsParDefaut();
  const erreurs: string[] = [];

  try {
    await verifierFacturesImpayees(supabase);
  } catch (erreur) {
    erreurs.push(
      `factures: ${erreur instanceof Error ? erreur.message : String(erreur)}`,
    );
  }

  try {
    await verifierAbonnementsExpirants(supabase);
  } catch (erreur) {
    erreurs.push(
      `abonnements: ${erreur instanceof Error ? erreur.message : String(erreur)}`,
    );
  }

  return { erreurs };
}
