/** Handler pour envoi de SMS asynchrone via la file d'attente de jobs.
 * 
 * Ce module est appelé par le worker (`worker.ts`) pour traiter les jobs
 * de type "sms.send". Il utilise un service SMS (Twilio, Vonage, etc.) pour l'envoi réel.
 */

import { SupabaseClient } from "@supabase/supabase-js";

/** Payload attendu pour un job sms.send */
export type SmsJobPayload = {
  to: string; // Numéro de téléphone international au format E.164 (ex: +1234567890)
  message: string;
  brand?: string; // Nom de l'expéditeur (optionnel)
  reference?: string; // Référence interne pour suivi
};

/** Envoie un SMS via le service configuré.
 * 
 * @param supabase Client Supabase pour accéder aux config/services
 * @param payload Données du SMS à envoyer
 * @returns Résultat de l'envoi
 */
export async function envoyerSMS(
  supabase: SupabaseClient,
  payload: SmsJobPayload
): Promise<{ success: boolean; sid: string; error?: string }> {
  try {
    // Ici, on utiliserait Twilio, Vonage ou un service SMS similaire
    // Pour l'instant, simulation avec logging
    console.log(`📱 Envoi SMS vers ${payload.to}`);
    console.log(`   Message: ${payload.message.substring(0, 50)}${payload.message.length > 50 ? "..." : ""}`);

    // TODO: Remplacer par l'appel réel au service SMS
    // Exemple: await supabase.rpc('send_sms', { ... });
    // ou utiliser l'API Twilio directement

    const sid = `SM_${Date.now()}_${Math.random().toString(36).substr(2, 9)}`;

    return {
      success: true,
      sid,
    };
  } catch (error) {
    const msg =
      error instanceof Error ? error.message : "Erreur inconnue lors de l'envoi SMS";
    console.error(`❌ Erreur envoi SMS: ${msg}`);
    return {
      success: false,
      sid: "",
      error: msg,
    };
  }
}

/** Alias pour compatibilité avec le worker existant */
export async function envoyerSmsLegacy(
  payload: { to: string; message: string }
): Promise<Record<string, unknown>> {
  const result = await envoyerSMS(
    {} as SupabaseClient,
    payload as SmsJobPayload
  );
  return {
    statut: result.success ? "envoyé" : "échec",
    sid: result.sid,
    error: result.error,
    envoyéLe: new Date().toISOString(),
  };
}