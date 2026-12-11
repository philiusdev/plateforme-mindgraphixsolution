// Registre des webhooks configures par site : retire avec la table
// `webhooks_config`. Aucun equivalent n'existe sur mgs et les routes v1
// repondent `410` (voir `lib/arrets-console-payload.ts`). Chaque fonction
// conserve sa forme historique mais refuse explicitement, sans lire le
// client recu en premier parametre.

import { genererWebhookId } from "./signing";

export { genererWebhookId };

/** Configuration d'un webhook enregistrée en base. */
export type WebhookConfig = {
  id: string;
  site_id: string;
  url: string;
  secret: string;
  evenements: string[];
  actif: boolean;
  dernier_envoi: string | null;
  nombre_envois: number;
  nombre_echecs: number;
  created_at: string;
  updated_at: string;
};

const REGISTRE_RETIRE =
  "WEBHOOKS_V1_RETIRES: le registre des webhooks de la console est arrêté, aucune configuration n'a été lue ni écrite.";

/** Enregistre une configuration de webhook : refuse, registre retire. */
export async function enregistrerWebhook(
  _client: unknown,
  _config: Omit<WebhookConfig, "id" | "created_at" | "updated_at" | "dernier_envoi" | "nombre_envois" | "nombre_echecs">,
): Promise<{ webhook: WebhookConfig | null; error: string | null }> {
  void _client;
  void _config;
  return { webhook: null, error: REGISTRE_RETIRE };
}

/** Recupere toutes les configurations d'un site : refuse, registre retire. */
export async function obtenirWebhooksParSite(
  _client: unknown,
  _siteId: string,
): Promise<{ webhooks: WebhookConfig[]; error: string | null }> {
  void _client;
  void _siteId;
  return { webhooks: [], error: REGISTRE_RETIRE };
}

/** Recupere une configuration par son ID : refuse, registre retire. */
export async function obtenirWebhookParId(
  _client: unknown,
  _id: string,
): Promise<{ webhook: WebhookConfig | null; error: string | null }> {
  void _client;
  void _id;
  return { webhook: null, error: REGISTRE_RETIRE };
}

/** Met a jour une configuration : refuse, registre retire. */
export async function mettreAJourWebhook(
  _client: unknown,
  _id: string,
  _misesAJour: Partial<Omit<WebhookConfig, "id" | "site_id" | "created_at">>,
): Promise<{ webhook: WebhookConfig | null; error: string | null }> {
  void _client;
  void _id;
  void _misesAJour;
  return { webhook: null, error: REGISTRE_RETIRE };
}

/** Supprime une configuration : refuse, registre retire. */
export async function supprimerWebhook(
  _client: unknown,
  _id: string,
): Promise<{ ok: boolean; error: string | null }> {
  void _client;
  void _id;
  return { ok: false, error: REGISTRE_RETIRE };
}

/** Compte les webhooks actifs d'un site : refuse, registre retire. */
export async function compterWebhooksActifs(
  _client: unknown,
  _siteId: string,
): Promise<{ count: number; error: string | null }> {
  void _client;
  void _siteId;
  return { count: 0, error: REGISTRE_RETIRE };
}

/** Note le resultat d'une livraison : refuse en levant, jamais en silence. */
export async function enregistrerResultatLivraison(
  _client: unknown,
  _webhookId: string,
  _succes: boolean,
  _erreur?: string | null,
): Promise<void> {
  void _client;
  void _webhookId;
  void _succes;
  void _erreur;
  throw new Error(REGISTRE_RETIRE);
}

/** Nettoie les anciens webhooks inactifs : refuse, registre retire. */
export async function nettoyerAnciens(
  _client: unknown,
  _ageMaxMs = 365 * 24 * 60 * 60_000,
): Promise<{ supprimes: number; error: string | null }> {
  void _client;
  void _ageMaxMs;
  return { supprimes: 0, error: REGISTRE_RETIRE };
}
