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
 * Liste les webhooks actifs d'un site avec leur statut de dernière livraison.
 *
 * Utilisé par le health-check pour évaluer la santé des webhooks sortants.
 */
export async function listerWebhooksActifs(
  supabase: import("@supabase/supabase-js").SupabaseClient,
  limite = 50,
): Promise<unknown[]> {
  const COLONNES_WEBHOOK = "id,site_id,url,secret,evenements,actif,dernier_envoi,nombre_envois,nombre_echecs,created_at,updated_at";
  const { data, error } = await supabase
    .from("webhooks_config")
    .select(COLONNES_WEBHOOK)
    .eq("actif", true)
    .order("created_at", { ascending: false })
    .limit(limite);

  if (error) {
    console.error("Erreur lors de la liste des webhooks actifs:", error);
    return [];
  }

  return data ?? [];
}
