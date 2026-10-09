import { createHmac, timingSafeEqual } from "node:crypto";

const UUID = /^[0-9a-f-]{36}$/i;

/**
 * @param {{ secret: string, requestId: string, timestamp: string, nonce: string }} value
 */
export function signerDemandeSnapshot({ secret, requestId, timestamp, nonce }) {
  if (
    Buffer.byteLength(secret) < 32 ||
    !UUID.test(requestId) ||
    !/^\d{13}$/.test(timestamp) ||
    !UUID.test(nonce)
  ) throw new Error("Parametres de signature du snapshot invalides.");
  return createHmac("sha256", secret)
    .update(`${timestamp}.${nonce}.${requestId}`)
    .digest("hex");
}

/**
 * @param {{ secret: string, requestId: string, timestamp: string, nonce: string, signature: string, now?: number }} value
 */
export function verifierDemandeSnapshot({
  secret,
  requestId,
  timestamp,
  nonce,
  signature,
  now = Date.now(),
}) {
  if (
    !/^\d{13}$/.test(timestamp) ||
    Math.abs(now - Number(timestamp)) > 60_000 ||
    !UUID.test(nonce) ||
    !/^[0-9a-f]{64}$/i.test(signature)
  ) return false;
  let expected;
  try {
    expected = signerDemandeSnapshot({ secret, requestId, timestamp, nonce });
  } catch {
    return false;
  }
  const actualBytes = Buffer.from(signature, "hex");
  const expectedBytes = Buffer.from(expected, "hex");
  return actualBytes.length === expectedBytes.length && timingSafeEqual(actualBytes, expectedBytes);
}
