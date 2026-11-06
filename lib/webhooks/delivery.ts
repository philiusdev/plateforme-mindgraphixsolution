// Livraison des webhooks sortants.
//
// Envoie les webhooks configurés vers les URLs des sites clients avec retry,
// signature HMAC, et gestion des échecs.

import { construireEnTetesWebhook, genererWebhookId, signerPayload } from "./signing";
import { fetchWebhookSecurise, verifierDestinationWebhook } from "./url";

/** Résultat d'une tentative de livraison. */
export type ResultatLivraison = {
  ok: boolean;
  statut?: number;
  corps?: string;
  erreur?: string;
};

/**
 * Envoie un webhook vers une URL donnée avec signature HMAC.
 *
 * Retourne le résultat de la tentative (succès ou échec).
 */
export async function livrerWebhook(
  url: string,
  secret: string,
  type: string,
  donnees: unknown,
): Promise<ResultatLivraison> {
  const webhookId = genererWebhookId();
  const timestamp = Date.now();
  const payload = JSON.stringify({
    type,
    donnees,
    timestamp: new Date().toISOString(),
    webhookId,
  });

  const signature = signerPayload(secret, `${webhookId}.${timestamp}.${payload}`);
  const enTetes = {
    "Content-Type": "application/json",
    "x-mgs-webhook-id": webhookId,
    "x-mgs-timestamp": String(timestamp),
    "x-mgs-signature": `t=${timestamp},v1=${signature}`,
  };

  const destinationRefusee = await verifierDestinationWebhook(url);
  if (destinationRefusee) {
    return { ok: false, erreur: destinationRefusee };
  }

  try {
    const response = await fetchWebhookSecurise(url, {
      method: "POST",
      headers: enTetes,
      body: payload,
      signal: AbortSignal.timeout(10_000),
    });

    const corps = await response.text();

    if (response.ok) {
      return { ok: true, statut: response.status, corps: corps.slice(0, 500) };
    }

    return { ok: false, statut: response.status, corps: corps.slice(0, 500) };
  } catch (erreur) {
    return {
      ok: false,
      erreur: erreur instanceof Error ? erreur.message : String(erreur),
    };
  }
}

/**
 * Tente de livrer un webhook avec retry automatique.
 *
 * Jusqu'à 3 tentatives avec backoff exponentiel (1s, 2s, 4s).
 */
export async function livrerWebhookAvecRetry(
  url: string,
  secret: string,
  type: string,
  donnees: unknown,
): Promise<ResultatLivraison> {
  let dernierResultat: ResultatLivraison = { ok: false, erreur: "Aucune tentative effectuée." };

  for (let tentative = 1; tentative <= 3; tentative += 1) {
    dernierResultat = await livrerWebhook(url, secret, type, donnees);
    if (dernierResultat.ok) {
      return dernierResultat;
    }

    if (tentative < 3) {
      await new Promise((resolve) => setTimeout(resolve, 1_000 * Math.pow(2, tentative - 1)));
    }
  }

  return dernierResultat;
}