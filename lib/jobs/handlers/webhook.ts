/** Handler pour appel de webhook sortant asynchrone via la file d'attente de jobs.
 * 
 * Ce module est appelé par le worker (`worker.ts`) pour traiter les jobs
 * de type "webhook.deliver". Il envoie les webhooks configurés par les sites
 * clients avec retry, signature HMAC et gestion des erreurs.
 */

import { SupabaseClient } from "@supabase/supabase-js";
import { construireEnTetesWebhook } from "@/lib/webhooks/signing";
import { fetchWebhookSecurise, verifierDestinationWebhook } from "@/lib/webhooks/url";

/** Payload attendu pour un job webhook.deliver */
export type WebhookJobPayload = {
  webhookId: string;
  url: string;
  secret?: string;
  evenement: string;
  donnees: Record<string, unknown>;
  retry?: number; // Numéro de retry courant
};

/** Envoie un webhook sortant avec retry et signature HMAC.
 * 
 * @param supabase Client Supabase pour accéder à la base de données
 * @param payload Données du webhook à délivrer
 * @returns Résultat de la délivrance
 */
export async function deliverWebhook(
  supabase: SupabaseClient,
  payload: WebhookJobPayload,
  siteIdImpose?: string | null
): Promise<{ success: boolean; status: number; error?: string }> {
  try {
    let { webhookId, url, secret } = payload;
    const { evenement, donnees, retry: _retry = 1 } = payload;

    // Un job rattache a une boutique ne choisit ni l'URL ni le secret : ils
    // viennent de `webhooks_config`, sinon un job pourrait appeler une adresse
    // interne (SSRF) ou signer avec un secret arbitraire.
    if (siteIdImpose) {
      if (!webhookId) {
        return { success: false, status: 0, error: "webhookId absent." };
      }
      const { data: config, error } = await supabase
        .from("webhooks_config")
        .select("id,url,secret,actif")
        .eq("id", webhookId)
        .eq("site_id", siteIdImpose)
        .maybeSingle();
      if (error) {
        return { success: false, status: 0, error: error.message };
      }
      if (!config || !config.actif) {
        return { success: false, status: 0, error: "Webhook introuvable ou inactif." };
      }
      webhookId = String(config.id);
      url = String(config.url);
      secret = String(config.secret);
    }

    if (!url) {
      return { success: false, status: 0, error: "URL de webhook absente." };
    }

    const urlRefusee = await verifierDestinationWebhook(url);
    if (urlRefusee) {
      return { success: false, status: 0, error: urlRefusee };
    }
    const urlSure = new URL(url).toString();

    // Générer le payload et les en-têtes de signature
    const timestampMs = Date.now();
    const timestamp = new Date(timestampMs).toISOString();
    const webhookPayload = JSON.stringify({
      webhookId,
      evenement,
      donnees,
      timestamp,
    });

    const headers = construireEnTetesWebhook(
      secret || "",
      webhookId,
      webhookPayload,
      timestampMs,
    );

    // Effectuer l'appel HTTP
    const response = await fetchWebhookSecurise(urlSure, {
      method: "POST",
      headers: headers,
      body: webhookPayload,
      // Timeout de 10 secondes pour éviter les blocages
      signal: AbortSignal.timeout(10_000),
    });

    const status = response.status;

    // Journaliser le résultat
    console.log(`🔗 Webhook diffusé → ${evenement}`);
    console.log(`   Hote: ${new URL(urlSure).host} (${urlSure.length} caractères — le chemin n'est jamais affiché, il peut porter un secret)`);
    console.log(`   Statut: ${status}`);

    return {
      success: response.ok,
      status,
    };
  } catch (error) {
    const msg =
      error instanceof Error ? error.message : "Erreur inconnue lors de la délivrance webhook";
    console.error(`❌ Erreur diffusion webhook: ${msg}`);

    return {
      success: false,
      status: 0,
      error: msg,
    };
  }
}

/** Alias pour compatibilité avec le worker existant */
export async function deliverWebhookLegacy(
  payload: { url: string; method: string; body: Record<string, unknown> }
): Promise<Record<string, unknown>> {
  // Pour la compatibilité, on suppose que le secret et l'événement sont connus
  const result = await deliverWebhook(
    {} as SupabaseClient,
    {
      webhookId: "temp",
      url: payload.url,
      secret: "",
      evenement: "test",
      donnees: payload.body,
      retry: 1,
    }
  );
  return {
    statut: result.success ? "reussi" : "échec",
    codeStatut: result.status,
    réponduLe: new Date().toISOString(),
    erreur: result.error,
  };
}