// Moteur de workflow d'automatisation MGS.
//
// Un workflow est une règle « si événement X, alors action Y ».
// Exemples : si facture impayée depuis 7 jours → envoyer email de relance + SMS.
//            si nouveau client → envoyer email de bienvenue + créer dossier.

import type { SupabaseClient } from "@supabase/supabase-js";
import { creerJob, type JobCreate, type JobType, type JobPriority } from "@/lib/jobs/queue";

/** Type d'événement déclencheur. */
export type TypeDeclencheur =
  | "facture_impayee_7j"
  | "facture_impayee_30j"
  | "abonnement_expirant_7j"
  | "nouvelle_demande"
  | "demande_acceptee"
  | "nouveau_client"
  | "paiement_echec";

/** Type d'action. */
export type TypeAction =
  | "envoyer_email"
  | "envoyer_sms"
  | "envoyer_webhook"
  | "creer_ticket"
  | "notifier_admin";

/** Définition d'un workflow. */
export type Workflow = {
  id: string;
  nom: string;
  description: string;
  declencheur: TypeDeclencheur;
  actions: TypeAction[];
  parametres: Record<string, unknown>;
  actif: boolean;
  createdAt: string;
  updatedAt: string;
};

/** Registre des workflows en mémoire. */
const workflows = new Map<string, Workflow>();

/** Enregistre un workflow. */
export function enregistrerWorkflow(workflow: Workflow): void {
  workflows.set(workflow.id, workflow);
}

/** Retourne tous les workflows actifs pour un déclencheur donné. */
export function getWorkflowsParDeclencheur(
  declencheur: TypeDeclencheur,
): Workflow[] {
  return Array.from(workflows.values()).filter(
    (w) => w.actif && w.declencheur === declencheur,
  );
}

/** Exécute un workflow : crée des jobs pour chaque action. */
export async function executerWorkflow(
  supabase: SupabaseClient,
  workflow: Workflow,
  donnees: Record<string, unknown>,
): Promise<{ creees: number; erreurs: string[] }> {
  let creees = 0;
  const erreurs: string[] = [];

  for (const action of workflow.actions) {
    try {
      const job: JobCreate = {
        type: actionToJobType(action),
        payload: {
          workflowId: workflow.id,
          action,
          declencheur: workflow.declencheur,
          donnees,
          parametres: workflow.parametres,
        },
        priority: "normale",
      };

      const { error } = await creerJob(supabase, job);
      if (error) {
        erreurs.push(`${action}: ${error}`);
        continue;
      }
      creees += 1;
    } catch (erreur) {
      erreurs.push(`${action}: ${erreur instanceof Error ? erreur.message : String(erreur)}`);
    }
  }

  return { creees, erreurs };
}

/** Convertit un type d'action en type de job. */
function actionToJobType(action: TypeAction): JobType {
  switch (action) {
    case "envoyer_email": return "email.send";
    case "envoyer_sms": return "sms.send";
    case "envoyer_webhook": return "webhook.deliver";
    case "creer_ticket": return "notification.push";
    case "notifier_admin": return "notification.push";
    default: return "notification.push";
  }
}

/**
 * Prépare les workflows par défaut de MGS.
 */
export function preparerWorkflowsParDefaut(): void {
  enregistrerWorkflow({
    id: "relance_facture_7j",
    nom: "Relance facture impayée (7 jours)",
    description: "Envoie un email et un SMS quand une facture est impayée depuis 7 jours.",
    declencheur: "facture_impayee_7j",
    actions: ["envoyer_email", "envoyer_sms"],
    parametres: { template: "relance_facture_7j" },
    actif: true,
    createdAt: new Date().toISOString(),
    updatedAt: new Date().toISOString(),
  });

  enregistrerWorkflow({
    id: "relance_facture_30j",
    nom: "Relance facture impayée (30 jours)",
    description: "Envoie un email de mise en demeure quand une facture est impayée depuis 30 jours.",
    declencheur: "facture_impayee_30j",
    actions: ["envoyer_email", "creer_ticket"],
    parametres: { template: "mise_en_demeure" },
    actif: true,
    createdAt: new Date().toISOString(),
    updatedAt: new Date().toISOString(),
  });

  enregistrerWorkflow({
    id: "abonnement_bientot_expire",
    nom: "Abonnement expirant dans 7 jours",
    description: "Envoie un email d'alerte quand un abonnement expire dans 7 jours.",
    declencheur: "abonnement_expirant_7j",
    actions: ["envoyer_email"],
    parametres: { template: "abonnement_expirant" },
    actif: true,
    createdAt: new Date().toISOString(),
    updatedAt: new Date().toISOString(),
  });

  enregistrerWorkflow({
    id: "nouvelle_demande_client",
    nom: "Nouvelle demande client",
    description: "Notifie l'administration quand un client crée une demande.",
    declencheur: "nouvelle_demande",
    actions: ["envoyer_email", "notifier_admin"],
    parametres: { template: "nouvelle_demande" },
    actif: true,
    createdAt: new Date().toISOString(),
    updatedAt: new Date().toISOString(),
  });
}