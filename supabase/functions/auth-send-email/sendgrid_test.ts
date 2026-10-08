import { construireRequeteSendGrid, envoyerAvecSendGrid } from "./sendgrid.ts";
import type { MailMessage } from "./smtp.ts";

const message: MailMessage = {
  from: "mgsweb.services@gmail.com",
  fromName: "MindGraphix Solution",
  to: "client@example.net",
  subject: "Votre code de connexion",
  text: "Code de connexion : 12345678",
  html: "<p>Code de connexion : 12345678</p>",
  replyTo: "mgsweb.services@gmail.com",
  messageId: "event-id@example.com",
};

Deno.test("SendGrid payload preserves sender, recipient, reply-to, and text alternatives", () => {
  const payload = construireRequeteSendGrid(message);
  if (payload.from.email !== message.from) {
    throw new Error("Sender address is missing.");
  }
  if (payload.from.name !== message.fromName) {
    throw new Error("Sender name is missing.");
  }
  if (payload.personalizations[0]?.to[0]?.email !== message.to) {
    throw new Error("Recipient is missing.");
  }
  if (payload.reply_to?.email !== message.replyTo) {
    throw new Error("Reply-to is missing.");
  }
  if (
    payload.content[0]?.type !== "text/plain" ||
    payload.content[0]?.value !== message.text
  ) {
    throw new Error("Plain-text alternative is missing.");
  }
  if (
    payload.content[1]?.type !== "text/html" ||
    payload.content[1]?.value !== message.html
  ) {
    throw new Error("HTML alternative is missing.");
  }
  if (payload.custom_args.message_id !== message.messageId) {
    throw new Error("Stable message identifier is missing.");
  }
});

Deno.test("SendGrid API uses bearer auth and accepts only HTTP 202", async () => {
  let requestUrl = "";
  let requestInit: RequestInit | undefined;
  const fetcher: typeof fetch = async (input, init) => {
    requestUrl = String(input);
    requestInit = init;
    return new Response(null, { status: 202 });
  };

  await envoyerAvecSendGrid({ apiKey: "secret-test-key" }, message, fetcher);

  if (requestUrl !== "https://api.sendgrid.com/v3/mail/send") {
    throw new Error("Unexpected SendGrid endpoint.");
  }
  if (
    new Headers(requestInit?.headers).get("Authorization") !==
      "Bearer secret-test-key"
  ) {
    throw new Error("SendGrid bearer authorization is missing.");
  }
  if (requestInit?.method !== "POST") {
    throw new Error("SendGrid request is not POST.");
  }
});

Deno.test("SendGrid errors never expose API response bodies or secrets", async () => {
  const fetcher: typeof fetch = async () =>
    new Response("secret-test-key rejected for private@example.net", {
      status: 401,
    });

  let error = "";
  try {
    await envoyerAvecSendGrid({ apiKey: "secret-test-key" }, message, fetcher);
  } catch (reason) {
    error = reason instanceof Error ? reason.message : "";
  }
  if (!error.includes("HTTP 401")) {
    throw new Error("SendGrid HTTP status is missing.");
  }
  if (
    error.includes("secret-test-key") || error.includes("private@example.net")
  ) {
    throw new Error("Sensitive SendGrid response content was exposed.");
  }
});

Deno.test("SendGrid rejects invalid addresses and CRLF header injection", () => {
  const invalid: MailMessage[] = [
    { ...message, from: "bad address" },
    { ...message, to: "client@example.net\r\nBcc: attacker@example.net" },
    { ...message, fromName: "MGS\r\nBcc: attacker@example.net" },
    { ...message, subject: "Login\r\nBcc: attacker@example.net" },
  ];

  for (const candidate of invalid) {
    let rejected = false;
    try {
      construireRequeteSendGrid(candidate);
    } catch {
      rejected = true;
    }
    if (!rejected) throw new Error("An invalid SendGrid message was accepted.");
  }
});
