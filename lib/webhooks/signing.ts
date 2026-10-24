// Signature HMAC des webhooks sortants.
//
// Chaque webhook envoyé par la plateforme est signé avec une clé secrète
// partagée. Le destinataire peut vérifier l'authenticité et l'intégrité
// du payload en recalculant la signature.

import crypto from "node:crypto";

/** Algorithme de signature utilisé. */
export const WEBHOOK_SIGNATURE_ALGO = "sha256";

/** Nom de l'en-tête portant la signature. */
export const WEBHOOK_SIGNATURE_HEADER = "x-mgs-signature";

/** Nom de l'en-tête portant l'identifiant du webhook. */
export const WEBHOOK_ID_HEADER = "x-mgs-webhook-id";

/** Nom de l'en-tête portant l'horodatage. */
export const WEBHOOK_TIMESTAMP_HEADER = "x-mgs-timestamp";

/** Tolerance de temps pour les attaques par rejeu (5 minutes). */
export const WEBHOOK_TOLERANCE_MS = 5 * 60_000;

/**
 * Calcule la signature HMAC-SHA256 d'un payload.
 */
export function signerPayload(
  secret: string,
  payload: string,
): string {
  return crypto.createHmac("sha256", secret).update(payload).digest("hex");
}

/**
 * Construit les en-têtes de signature pour un webhook.
 *
 * Retourne un objet avec les en-têtes à ajouter à la requête HTTP sortante.
 *
 * @param secret       Clé secrète partagée pour la signature HMAC.
 * @param webhookId    Identifiant unique du webhook.
 * @param payload      Corps JSON sérialisé à envoyer.
 * @param timestampMs  (facultatif) Horodatage Unix en millisecondes pour les tests.
 */
export function construireEnTetesWebhook(
  secret: string,
  webhookId: string,
  payload: string,
  timestampMs?: number,
): Record<string, string> {
  const timestamp = timestampMs ?? Date.now();
  const signature = signerPayload(secret, `${webhookId}.${timestamp}.${payload}`);

  return {
    [WEBHOOK_SIGNATURE_HEADER]: `t=${timestamp},v1=${signature}`,
    [WEBHOOK_ID_HEADER]: webhookId,
    [WEBHOOK_TIMESTAMP_HEADER]: String(timestamp),
    "Content-Type": "application/json",
  };
}

/**
 * Vérifie la signature d'un webhook entrant.
 *
 * Retourne `true` si la signature est valide et dans la fenêtre de tolérance.
 */
export function verifierSignatureWebhook(
  secret: string,
  enTetes: Record<string, string | string[] | undefined>,
  payload: string,
): { valide: boolean; reason?: string } {
  const signatureHeader = enTetes[WEBHOOK_SIGNATURE_HEADER];
  const timestampHeader = enTetes[WEBHOOK_TIMESTAMP_HEADER];

  if (!signatureHeader || !timestampHeader) {
    return { valide: false, reason: "En-têtes de signature manquants." };
  }

  const signatureValue = Array.isArray(signatureHeader) ? signatureHeader[0] : signatureHeader;
  const timestampValue = Array.isArray(timestampHeader) ? timestampHeader[0] : timestampHeader;

  const timestamp = Number(timestampValue);
  if (!Number.isFinite(timestamp)) {
    return { valide: false, reason: "Horodatage invalide." };
  }

  const maintenant = Date.now();
  if (Math.abs(maintenant - timestamp) > WEBHOOK_TOLERANCE_MS) {
    return { valide: false, reason: "Horodatage hors fenêtre de tolérance (rejeu ?)." };
  }

  const webhookIdHeader = enTetes[WEBHOOK_ID_HEADER];

  const webhookId =
    Array.isArray(webhookIdHeader) ? webhookIdHeader[0] : webhookIdHeader ?? "";

  const attendu = signerPayload(secret, `${webhookId}.${timestampValue}.${payload}`);
  // On extrait le v1=... du header t=...,v1=...
  const match = signatureValue.match(/v1=([a-f0-9]+)/);
  if (!match) {
    return { valide: false, reason: "Format de signature invalide." };
  }

  const signatureReçue = match[1];
  if (signatureReçue.length !== attendu.length) {
    return { valide: false, reason: "Signature invalide." };
  }

  const estValide = crypto.timingSafeEqual(
    Buffer.from(signatureReçue, "hex"),
    Buffer.from(attendu, "hex"),
  );

  return { valide: estValide, reason: estValide ? undefined : "Signature ne correspond pas." };
}

/** Type retourné par une tentative de délivrance de webhook. */
export type WebhookDelivery = {
  success: boolean;
  status: number;
  error?: string;
};

export function genererWebhookId(): string {
  return `wh_${crypto.randomBytes(12).toString("hex")}`;
}