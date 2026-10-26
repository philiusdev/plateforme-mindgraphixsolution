/** Handler d'envoi de SMS asynchrone via la file d'attente de jobs.
 *
 * Le worker traite les jobs `sms.send` avec le meme prestataire que la route
 * `/api/v1/notifications/sms` (Wave ou Orange Money). Sans cle configuree, le
 * job echoue au lieu d'etre marque « envoye » sans envoi reel.
 */

import type { SupabaseClient } from "@supabase/supabase-js";

/** Payload attendu pour un job sms.send */
export type SmsJobPayload = {
  to: string; // Numero de telephone international au format E.164 (ex: +1234567890)
  message: string;
  brand?: string; // Nom de l'expediteur (optionnel)
  reference?: string; // Reference interne pour suivi
  canal?: "wave" | "orange_money";
};

/** Envoie un SMS via le prestataire configure. */
export async function envoyerSMS(
  _supabase: SupabaseClient,
  payload: SmsJobPayload
): Promise<{ success: boolean; sid: string; error?: string }> {
  const to = typeof payload.to === "string" ? payload.to.trim() : "";
  const message = typeof payload.message === "string" ? payload.message.trim() : "";

  if (to.length < 8 || !message) {
    return {
      success: false,
      sid: "",
      error: "Numero et message sont requis pour envoyer un SMS.",
    };
  }

  const provider = payload.canal ?? process.env.MGS_SMS_PROVIDEUR ?? "wave";
  const apiKey = provider === "wave"
    ? process.env.WAVE_API_KEY
    : process.env.ORANGE_MONEY_API_KEY;

  if (!apiKey) {
    return {
      success: false,
      sid: "",
      error: `Le prestataire SMS ${provider} n'est pas configure.`,
    };
  }

  try {
    const endpoint = provider === "wave"
      ? "https://api.wave.com/v1/sms"
      : "https://api.orangemoney.com/v1/sms";
    const body = provider === "wave"
      ? { phone: to, message, api_key: apiKey }
      : { destinataire: to, contenu: message, cle_api: apiKey };

    const response = await fetch(endpoint, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(body),
      signal: AbortSignal.timeout(10_000),
    });

    if (!response.ok) {
      const corps = await response.text().catch(() => "");
      return {
        success: false,
        sid: "",
        error: `Le prestataire SMS a refuse l'envoi (HTTP ${response.status})${corps ? ` : ${corps.slice(0, 200)}` : ""}.`,
      };
    }

    const resultat = (await response.json().catch(() => null)) as { sid?: string; id?: string } | null;
    return {
      success: true,
      sid: resultat?.sid ?? resultat?.id ?? `sms_${Date.now()}`,
    };
  } catch (error) {
    const msg =
      error instanceof Error ? error.message : "Erreur inconnue lors de l'envoi SMS";
    console.error(`Erreur envoi SMS: ${msg}`);
    return {
      success: false,
      sid: "",
      error: msg,
    };
  }
}

/** Alias pour compatibilite avec le worker existant */
export async function envoyerSmsLegacy(
  payload: { to: string; message: string }
): Promise<Record<string, unknown>> {
  const result = await envoyerSMS(
    {} as SupabaseClient,
    payload as SmsJobPayload
  );
  return {
    statut: result.success ? "envoye" : "echec",
    sid: result.sid,
    error: result.error,
    envoyeLe: new Date().toISOString(),
  };
}
