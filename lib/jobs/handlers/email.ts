/** Handler d'envoi d'email asynchrone via la file d'attente de jobs.
 *
 * Le worker traite les jobs `email.send` en appelant Resend. Sans
 * `RESEND_API_KEY`, le job echoue avec un message explicite : il ne doit pas
 * etre marque « envoye » alors que rien n'est parti.
 */

import type { SupabaseClient } from "@supabase/supabase-js";

/** Payload attendu pour un job email.send */
export type EmailJobPayload = {
  to: string;
  subject: string;
  html: string;
  text?: string;
  template?: string;
  variables?: Record<string, unknown>;
};

/** Envoie un email via Resend. */
export async function envoyerEmail(
  _supabase: SupabaseClient,
  payload: EmailJobPayload
): Promise<{ success: boolean; messageId: string; error?: string }> {
  const to = typeof payload.to === "string" ? payload.to.trim() : "";
  const subject = typeof payload.subject === "string" ? payload.subject.trim() : "";
  const html = typeof payload.html === "string" ? payload.html : "";
  const text = typeof payload.text === "string" ? payload.text : undefined;

  if (!to || !subject || (!html && !text)) {
    return {
      success: false,
      messageId: "",
      error: "Destinataire, sujet et contenu sont requis pour envoyer un email.",
    };
  }

  const apiKey = process.env.RESEND_API_KEY;
  if (!apiKey) {
    return {
      success: false,
      messageId: "",
      error: "RESEND_API_KEY n'est pas configurée.",
    };
  }

  try {
    const response = await fetch("https://api.resend.com/emails", {
      method: "POST",
      headers: {
        Authorization: `Bearer ${apiKey}`,
        "Content-Type": "application/json",
      },
      body: JSON.stringify({
        from: process.env.MGS_EMAIL_FROM || "MindGraphixSolution <noreply@mindgraphixsolution.com>",
        to,
        subject,
        text: text ?? html,
        html: html || text,
      }),
      signal: AbortSignal.timeout(10_000),
    });

    if (!response.ok) {
      const corps = await response.text().catch(() => "");
      return {
        success: false,
        messageId: "",
        error: `Resend a refuse l'email (HTTP ${response.status})${corps ? ` : ${corps.slice(0, 200)}` : ""}.`,
      };
    }

    const resultat = (await response.json().catch(() => null)) as { id?: string } | null;
    return {
      success: true,
      messageId: resultat?.id ?? `email_${Date.now()}`,
    };
  } catch (error) {
    const msg =
      error instanceof Error ? error.message : "Erreur inconnue lors de l'envoi d'email";
    console.error(`Erreur envoi email: ${msg}`);
    return {
      success: false,
      messageId: "",
      error: msg,
    };
  }
}

/** Alias pour compatibilite avec le worker existant */
export async function envoyerEmailLegacy(
  payload: { to: string; subject: string; html: string; text?: string }
): Promise<Record<string, unknown>> {
  const result = await envoyerEmail(
    {} as SupabaseClient,
    payload as EmailJobPayload
  );
  return {
    statut: result.success ? "envoye" : "echec",
    messageId: result.messageId,
    error: result.error,
    envoyeLe: new Date().toISOString(),
  };
}
