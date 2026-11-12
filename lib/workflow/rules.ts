// Règles de déclenchement de workflows.
//
// Définit quels événements métier déclenchent quels workflows.
// Appelées depuis les routes métier (création de demande, paiement, facture, etc.).

import type { SupabaseClient } from "@supabase/supabase-js";
import { executerWorkflow, getWorkflowsParDeclencheur } from "./engine";

/**
 * Déclenche les workflows associés à un événement.
 */
export async function declencherWorkflow(
  supabase: SupabaseClient,
  declencheur: Parameters<typeof getWorkflowsParDeclencheur>[0],
  donnees: Record<string, unknown>,
): Promise<{ totalCrees: number; totalErreurs: number; details: string[] }> {
  const siteId = typeof donnees.siteId === "string" ? donnees.siteId : undefined;
  const workflows = getWorkflowsParDeclencheur(declencheur, siteId);
  let totalCrees = 0;
  let totalErreurs = 0;
  const details: string[] = [];

  for (const w of workflows) {
    const { creees, erreurs } = await executerWorkflow(supabase, w, donnees);
    totalCrees += creees;
    totalErreurs += erreurs.length;
    for (const e of erreurs) {
      details.push(`${w.id}: ${e}`);
    }
  }

  return { totalCrees, totalErreurs, details };
}

/**
 * Vérifie les factures impayées et déclenche les workflows de relance.
 */
export async function verifierFacturesImpayees(
  supabase: SupabaseClient,
): Promise<void> {
  const maintenant = new Date();
  const septJours = new Date(maintenant.getTime() - 7 * 24 * 60 * 60 * 1000);
  const trenteJours = new Date(maintenant.getTime() - 30 * 24 * 60 * 60 * 1000);

  const { data: factures } = await supabase
    .from("factures")
    .select("id,site_id,montant,devise,date_echeance,statut")
    .eq("statut", "impayee");

  for (const f of factures ?? []) {
    const echeance = f.date_echeance ? new Date(f.date_echeance) : null;
    if (!echeance) continue;

    if (echeance <= septJours && echeance > trenteJours) {
      await declencherWorkflow(supabase, "facture_impayee_7j", {
        factureId: f.id,
        siteId: f.site_id,
        montant: f.montant,
        devise: f.devise,
        dateEcheance: f.date_echeance,
      });
    } else if (echeance <= trenteJours) {
      await declencherWorkflow(supabase, "facture_impayee_30j", {
        factureId: f.id,
        siteId: f.site_id,
        montant: f.montant,
        devise: f.devise,
        dateEcheance: f.date_echeance,
      });
    }
  }
}

/**
 * Vérifie les abonnements expirant bientôt et déclenche les alertes.
 */
export async function verifierAbonnementsExpirants(
  supabase: SupabaseClient,
): Promise<void> {
  const maintenant = new Date();
  const septJours = new Date(maintenant.getTime() + 7 * 24 * 60 * 60 * 1000);

  const { data: abonnements } = await supabase
    .from("agency_subscriptions")
    .select("id,tenant_id,date_fin,statut")
    .eq("statut", "active")
    .lte("date_fin", septJours.toISOString())
    .gte("date_fin", maintenant.toISOString());

  for (const a of abonnements ?? []) {
    await declencherWorkflow(supabase, "abonnement_expirant_7j", {
      abonnementId: a.id,
      tenantId: a.tenant_id,
      dateExpiration: a.date_fin,
    });
  }
}