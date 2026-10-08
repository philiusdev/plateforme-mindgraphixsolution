/** Envoie les courriels Auth via l'API SendGrid sans exposer la cle API ni le corps des reponses d'erreur. */
import type { MailMessage } from "./smtp.ts";

const SENDGRID_MAIL_SEND_URL = "https://api.sendgrid.com/v3/mail/send";

type SendGridPayload = {
  personalizations: Array<{ to: Array<{ email: string }> }>;
  from: { email: string; name: string };
  reply_to?: { email: string };
  subject: string;
  content: Array<{ type: string; value: string }>;
  custom_args: { message_id: string };
};

type SendGridConfig = {
  apiKey: string;
};

function adresseValide(value: string): boolean {
  return value.length <= 254 &&
    /^[A-Z0-9.!#$%&'*+/=?^_`{|}~-]+@[A-Z0-9](?:[A-Z0-9-]{0,61}[A-Z0-9])?(?:\.[A-Z0-9](?:[A-Z0-9-]{0,61}[A-Z0-9])?)+$/i
      .test(value);
}

export function construireRequeteSendGrid(
  message: MailMessage,
): SendGridPayload {
  if (
    !adresseValide(message.from) || !adresseValide(message.to) ||
    (message.replyTo && !adresseValide(message.replyTo))
  ) {
    throw new Error("Invalid SendGrid email address.");
  }
  if (
    /[\r\n]/.test(message.fromName) ||
    /[\r\n]/.test(message.subject) ||
    /[\r\n]/.test(message.messageId)
  ) {
    throw new Error("Invalid SendGrid email header.");
  }

  return {
    personalizations: [{ to: [{ email: message.to }] }],
    from: { email: message.from, name: message.fromName },
    ...(message.replyTo ? { reply_to: { email: message.replyTo } } : {}),
    subject: message.subject,
    content: [
      { type: "text/plain", value: message.text },
      { type: "text/html", value: message.html },
    ],
    custom_args: { message_id: message.messageId },
  };
}

export async function envoyerAvecSendGrid(
  config: SendGridConfig,
  message: MailMessage,
  fetcher: typeof fetch = fetch,
): Promise<void> {
  if (!config.apiKey.trim()) {
    throw new Error("SendGrid API key is not configured.");
  }

  const response = await fetcher(SENDGRID_MAIL_SEND_URL, {
    method: "POST",
    headers: {
      Authorization: `Bearer ${config.apiKey}`,
      "Content-Type": "application/json",
    },
    body: JSON.stringify(construireRequeteSendGrid(message)),
    signal: AbortSignal.timeout(10_000),
  });

  if (response.status !== 202) {
    throw new Error(`SendGrid rejected the email (HTTP ${response.status}).`);
  }
}
