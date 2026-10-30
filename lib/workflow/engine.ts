// Moteur de workflow d'automatisation MGS.
//
// Un workflow est une règle « si événement X, alors action Y ».
// Exemples : si facture impayée depuis 7 jours → envoyer email de relance + SMS.
//            si nouveau client → envoyer email de bienvenue + créer dossier.

import type { SupabaseClient } from "@supabase/supabase-js";
import {
  creerJob,
  serialiserStable,
  type JobCreate,
  type JobType,
} from "@/lib/jobs/queue";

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
  /** Site proprietaire. Absent pour les workflows internes de la plateforme. */
  siteId?: string;
  createdAt: string;
  updatedAt: string;
};

/** Registre des workflows en mémoire. */
const workflows = new Map<string, Workflow>();

/** Enregistre un workflow. */
export function enregistrerWorkflow(workflow: Workflow): void {
  workflows.set(workflow.id, workflow);
}

/**
 * Retourne les workflows actifs pour un declencheur et une portee donnes.
 *
 * Sans `siteId`, seuls les workflows internes de la plateforme sont rendus :
 * un workflow cree par un site ne doit jamais s'executer pour un autre.
 */
export function getWorkflowsParDeclencheur(
  declencheur: TypeDeclencheur,
  siteId?: string,
): Workflow[] {
  return Array.from(workflows.values()).filter((w) =>
    w.actif &&
    w.declencheur === declencheur &&
    (siteId ? w.siteId === siteId : w.siteId === undefined)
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

  const siteId = typeof donnees.siteId === "string" ? donnees.siteId : null;
  if (workflow.siteId && workflow.siteId !== siteId) {
    return {
      creees: 0,
      erreurs: ["workflow: portee site absente ou differente."],
    };
  }

  // La meme facture, le meme abonnement ou la meme demande ne doit pas creer
  // un job a chaque passage du cron. La cle est stable tant que les donnees
  // metier le sont.
  const cle = `${workflow.id}:${serialiserStable(donnees)}`;
  // La cle d'idempotence est ensuite hachee dans `creerJob` : elle reste
  // stable meme si l'ordre des proprietes change entre deux passages.

  for (const action of workflow.actions) {
    try {
      const payload = payloadPourAction(action, workflow, donnees, siteId);
      if (!payload) {
        erreurs.push(`${action}: destinataire ou configuration absent.`);
        continue;
      }

      const job: JobCreate = {
        type: actionToJobType(action),
        payload,
        priority: "normale",
        siteId,
        idempotencyKey: `${cle}:${action}`,
        meta: { workflowId: workflow.id, ...(siteId ? { siteId } : {}) },
      };

      const { error, cree } = await creerJob(supabase, job);
      if (error) {
        erreurs.push(`${action}: ${error}`);
        continue;
      }
      if (cree) creees += 1;
    } catch (erreur) {
      erreurs.push(`${action}: ${erreur instanceof Error ? erreur.message : String(erreur)}`);
    }
  }

  return { creees, erreurs };
}

/** Construit le payload attendu par le handler de chaque action. */
function payloadPourAction(
  action: TypeAction,
  workflow: Workflow,
  donnees: Record<string, unknown>,
  siteId: string | null,
): Record<string, unknown> | null {
  const parametres = workflow.parametres;
  const sujet = texte(parametres.sujet) ?? workflow.nom;
  const message = texte(parametres.message)
    ?? `${workflow.nom}\n\n${JSON.stringify(donnees, null, 2)}`;

  if (action === "envoyer_email") {
    const to = texte(donnees.email) ?? texte(donnees.destinataire) ?? texte(donnees.to);
    if (!to) return null;
    return {
      to,
      subject: sujet,
      text: message,
      html: `<p>${echapperHtml(sujet)}</p><pre>${echapperHtml(message)}</pre>`,
      template: texte(parametres.template),
      variables: donnees,
    };
  }

  if (action === "envoyer_sms") {
    const to = texte(donnees.telephone) ?? texte(donnees.phone) ?? texte(donnees.to);
    if (!to) return null;
    return {
      to,
      message,
      brand: texte(parametres.brand),
      reference: texte(donnees.reference),
      canal: parametres.canal,
    };
  }

  if (action === "envoyer_webhook") {
    const webhookId = texte(donnees.webhookId) ?? texte(parametres.webhookId);
    if (!webhookId) return null;
    return {
      webhookId,
      // Pour un job rattache a une boutique, le handler relit l'URL et le
      // secret dans `webhooks_config` et ignore ces deux champs.
      url: texte(parametres.url),
      secret: texte(parametres.secret),
      evenement: workflow.declencheur,
      donnees,
    };
  }

  const agenceId = texte(donnees.tenantId) ?? texte(donnees.agenceId);
  return {
    type: `workflow.${workflow.declencheur}`,
    cible: siteId ? "site" : agenceId ? "agence" : "tous",
    donnees: {
      workflowId: workflow.id,
      declencheur: workflow.declencheur,
      ...donnees,
    },
    metadata: { siteId: siteId ?? undefined, agenceId },
  };
}

function texte(valeur: unknown): string | undefined {
  return typeof valeur === "string" && valeur.trim() ? valeur.trim() : undefined;
}

function echapperHtml(valeur: string): string {
  return valeur
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;");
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
    description: "Alerte l'administration quand une facture est impayée depuis 7 jours.",
    declencheur: "facture_impayee_7j",
    actions: ["notifier_admin", "creer_ticket"],
    parametres: { template: "relance_facture_7j" },
    actif: true,
    createdAt: new Date().toISOString(),
    updatedAt: new Date().toISOString(),
  });

  enregistrerWorkflow({
    id: "relance_facture_30j",
    nom: "Relance facture impayée (30 jours)",
    description: "Alerte l'administration et ouvre un ticket quand une facture est impayée depuis 30 jours.",
    declencheur: "facture_impayee_30j",
    actions: ["notifier_admin", "creer_ticket"],
    parametres: { template: "mise_en_demeure" },
    actif: true,
    createdAt: new Date().toISOString(),
    updatedAt: new Date().toISOString(),
  });

  enregistrerWorkflow({
    id: "abonnement_bientot_expire",
    nom: "Abonnement expirant dans 7 jours",
    description: "Alerte l'administration quand un abonnement expire dans 7 jours.",
    declencheur: "abonnement_expirant_7j",
    actions: ["notifier_admin"],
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
    actions: ["notifier_admin"],
    parametres: { template: "nouvelle_demande" },
    actif: true,
    createdAt: new Date().toISOString(),
    updatedAt: new Date().toISOString(),
  });
}