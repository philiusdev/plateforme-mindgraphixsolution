/** Handler pour envoi d'email asynchrone via la file d'attente de jobs.
 * 
 * Ce module est appelé par le worker (`worker.ts`) pour traiter les jobs
 * de type "email.send". Il utilise Supabase SendGrid ou un service d'email
 * transactionnel pour l'envoi réel.
 */

import { SupabaseClient } from "@supabase/supabase-js";

/** Payload attendu pour un job email.send */
export type EmailJobPayload = {
  to: string;
  subject: string;
  html: string;
  text?: string;
  template?: string;
  variables?: Record<string, unknown>;
};

/** Envoie un email via le service configuré.
 * 
 * @param supabase Client Supabase pour accéder aux config/services
 * @param payload Données de l'email à envoyer
 * @returns Résultat de l'envoi
 */
export async function envoyerEmail(
  supabase: SupabaseClient,
  payload: EmailJobPayload
): Promise<{ success: boolean; messageId: string; error?: string }> {
  try {
    // Ici, on utiliserait SendGrid, Mailgun ou un service similaire
    // Pour l'instant, simulation avec logging
    console.log(`📧 Envoi d'email vers ${payload.to}`);
    console.log(`   Sujet: ${payload.subject}`);
    console.log(`   Template: ${payload.template || "personnalisé"}`);
    console.log(`   Variables: ${JSON.stringify(payload.variables || {})}`);

    // TODO: Remplacer par l'appel réel au service d'email
    // Exemple: await supabase.rpc('send_email', { ... });
    // ou utiliser l'API SendGrid directement

    const messageId = `email_${Date.now()}_${Math.random().toString(36).substr(2, 9)}`;

    return {
      success: true,
      messageId,
    };
  } catch (error) {
    const msg =
      error instanceof Error ? error.message : "Erreur inconnue lors de l'envoi d'email";
    console.error(`❌ Erreur envoi email: ${msg}`);
    return {
      success: false,
      messageId: "",
      error: msg,
    };
  }
}

/** Alias pour compatibilité avec le worker existant */
export async function envoyerEmailLegacy(
  payload: { to: string; subject: string; html: string; text?: string }
): Promise<Record<string, unknown>> {
  const result = await envoyerEmail(
    {} as SupabaseClient,
    payload as EmailJobPayload
  );
  return {
    statut: result.success ? "envoyé" : "échec",
    messageId: result.messageId,
    error: result.error,
    envoyéLe: new Date().toISOString(),
  };
}