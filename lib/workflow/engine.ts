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
): Promise<{ creees: number; erreurs: string[]; ignorees: string[] }> {
  let creees = 0;
  const erreurs: string[] = [];
  const ignorees: string[] = [];

  const siteId = typeof donnees.siteId === "string" ? donnees.siteId : null;
  if (workflow.siteId && workflow.siteId !== siteId) {
    return {
      creees: 0,
      erreurs: ["workflow: portee site absente ou differente."],
      ignorees: [],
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

      const typeJob = actionToJobType(action);
      if (!typeJob) {
        // Aucun canal reel : on n'enfile pas un job qui ferait semblant.
        ignorees.push(`${action}: aucun canal reel configure; action ignoree`);
        continue;
      }

      const job: JobCreate = {
        type: typeJob,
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

  return { creees, erreurs, ignorees };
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

  return null;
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

/**
 * Convertit un type d'action en type de job.
 * null = action sans canal reel sur cet hebergement : on ne fait pas semblant
 * d'avoir agi. L'alerte existe deja dans l'ecran Notifications de la console
 * (calcule a l'ouverture : factures echues, abonnements, comptes verrouilles).
 */
function actionToJobType(action: TypeAction): JobType | null {
  switch (action) {
    case "envoyer_email": return "email.send";
    case "envoyer_sms": return "sms.send";
    case "envoyer_webhook": return "webhook.deliver";
    default: return null;
  }
}
