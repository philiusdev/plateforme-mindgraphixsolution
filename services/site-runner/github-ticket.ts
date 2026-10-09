import { createHmac, randomUUID, timingSafeEqual } from "node:crypto";

import { signerDemandeSnapshot, verifierDemandeSnapshot } from "./github-hmac.mjs";

export { signerDemandeSnapshot, verifierDemandeSnapshot };

const TICKET_TTL_MS = 5 * 60_000;

export type TicketSnapshot = {
  request_id: string;
  site_id: string;
  branch: string;
  issued_at: number;
  nonce: string;
};

export function creerTicketSnapshot({
  secret,
  requestId,
  siteId,
  branch,
  now = Date.now(),
}: {
  secret: string;
  requestId: string;
  siteId: string;
  branch: string;
  now?: number;
}): string {
  if (Buffer.byteLength(secret) < 32) {
    throw new Error("MGS_SITE_RUNNER_HMAC_SECRET doit contenir au moins 32 octets.");
  }
  const ticket: TicketSnapshot = {
    request_id: requestId,
    site_id: siteId,
    branch,
    issued_at: now,
    nonce: randomUUID(),
  };
  const payload = Buffer.from(JSON.stringify(ticket)).toString("base64url");
  const signature = createHmac("sha256", secret).update(payload).digest("hex");
  return `${payload}.${signature}`;
}

export function verifierTicketSnapshot({
  secret,
  token,
  now = Date.now(),
}: {
  secret: string;
  token: string;
  now?: number;
}): TicketSnapshot | null {
  if (Buffer.byteLength(secret) < 32 || token.length > 2_048) return null;
  const separator = token.lastIndexOf(".");
  if (separator < 1) return null;
  const payload = token.slice(0, separator);
  const suppliedSignature = token.slice(separator + 1);
  if (!/^[0-9a-f]{64}$/i.test(suppliedSignature)) return null;
  const expectedSignature = createHmac("sha256", secret).update(payload).digest();
  const decodedSignature = Buffer.from(suppliedSignature, "hex");
  if (decodedSignature.length !== expectedSignature.length || !timingSafeEqual(decodedSignature, expectedSignature)) {
    return null;
  }

  try {
    const value = JSON.parse(Buffer.from(payload, "base64url").toString("utf8")) as Partial<TicketSnapshot>;
    if (
      typeof value.request_id !== "string" ||
      !/^[0-9a-f-]{36}$/i.test(value.request_id) ||
      typeof value.site_id !== "string" ||
      !/^[0-9a-f-]{36}$/i.test(value.site_id) ||
      typeof value.branch !== "string" ||
      typeof value.issued_at !== "number" ||
      !Number.isSafeInteger(value.issued_at) ||
      typeof value.nonce !== "string" ||
      !/^[0-9a-f-]{36}$/i.test(value.nonce) ||
      value.issued_at > now + 30_000 ||
      now - value.issued_at > TICKET_TTL_MS
    ) return null;
    return value as TicketSnapshot;
  } catch {
    return null;
  }
}

export function nouvelIdentifiantExecution(): string {
  return randomUUID();
}
