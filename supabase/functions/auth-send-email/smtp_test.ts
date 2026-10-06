import { formatSmtpMessage } from "./smtp.ts";

const baseMessage = {
  from: "login@example.com",
  fromName: "Faso Mode",
  to: "client@example.net",
  subject: "Votre accès sécurisé",
  text: "Votre code : 12345678",
  html: "<p>Votre code : 12345678</p>",
  replyTo: "support@example.com",
  messageId: "event@example.com",
};

Deno.test("SMTP message includes branded sender and both text alternatives", () => {
  const message = formatSmtpMessage(baseMessage);

  if (!message.includes("From: =?UTF-8?B?")) throw new Error("Sender name is missing.");
  if (!message.includes("To: <client@example.net>")) throw new Error("Recipient is missing.");
  if (!message.includes("Reply-To: <support@example.com>")) throw new Error("Reply-to is missing.");
  if (!message.includes("Content-Type: text/plain; charset=\"UTF-8\"")) {
    throw new Error("Plain-text alternative is missing.");
  }
  if (!message.includes("Content-Type: text/html; charset=\"UTF-8\"")) {
    throw new Error("HTML alternative is missing.");
  }
  if (message.includes("12345678")) throw new Error("Authentication code must be MIME-encoded.");
});

Deno.test("SMTP message rejects header injection and invalid mailboxes", () => {
  const invalid = [
    { ...baseMessage, fromName: "Faso Mode\r\nBcc: attacker@example.net" },
    { ...baseMessage, to: "client@example.net\r\nBcc: attacker@example.net" },
    { ...baseMessage, replyTo: "support@example.com\r\nBcc: attacker@example.net" },
    { ...baseMessage, messageId: "event@example.com\r\nBcc: attacker@example.net" },
  ];

  for (const message of invalid) {
    let rejected = false;
    try {
      formatSmtpMessage(message);
    } catch {
      rejected = true;
    }
    if (!rejected) throw new Error("An invalid message header was accepted.");
  }
});

Deno.test("SMTP message encodes non-ASCII subjects safely", () => {
  const message = formatSmtpMessage(baseMessage);
  const subject = message.split("\r\n").find((line) => line.startsWith("Subject: "));
  if (!subject?.includes("=?UTF-8?B?")) throw new Error("Subject is not MIME encoded.");
  if (subject.includes("Votre accès")) throw new Error("Raw Unicode subject was emitted.");
});
