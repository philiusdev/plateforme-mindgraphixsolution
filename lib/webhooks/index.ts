// Barrel export pour le module webhooks.
export {
  enregistrerWebhook,
  obtenirWebhooksParSite,
  obtenirWebhookParId,
  mettreAJourWebhook,
  supprimerWebhook,
  compterWebhooksActifs,
  enregistrerResultatLivraison,
  nettoyerAnciens,
} from "./registry";
export type { WebhookConfig } from "./registry";

export {
  WEBHOOK_SIGNATURE_ALGO,
  WEBHOOK_SIGNATURE_HEADER,
  WEBHOOK_ID_HEADER,
  WEBHOOK_TIMESTAMP_HEADER,
  WEBHOOK_TOLERANCE_MS,
  signerPayload,
  construireEnTetesWebhook,
  verifierSignatureWebhook,
  genererWebhookId,
  type WebhookDelivery,
} from "./signing";
export type { WebhookDelivery as WebhookDeliveryResult } from "./signing";

export { WEBHOOK_EVENTS, WEBHOOK_EVENT_DESCRIPTIONS } from "./events";
export type { WebhookEventName, WebhookPayload } from "./events";

export { livrerWebhook, livrerWebhookAvecRetry, type ResultatLivraison } from "./delivery";

/**
 * Liste des webhooks actifs : retiree avec le registre.
 *
 * Le health-check qui l'appelait recoit une erreur explicite plutot qu'une
 * liste vide presentee comme un constat : aucun webhook n'est liste ici.
 */
export async function listerWebhooksActifs(
  _client: unknown,
  _limite = 50,
): Promise<unknown[]> {
  void _client;
  void _limite;
  throw new Error(
    "WEBHOOKS_V1_RETIRES: le registre des webhooks de la console est arrêté, aucun webhook actif ne peut être listé.",
  );
}
