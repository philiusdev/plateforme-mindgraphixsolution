import { assertEquals } from "jsr:@std/assert";
import { attenteEnvoi, MESSAGE_ATTENTE_ENVOI } from "./frequence-envoi.ts";

Deno.test("rate limit message returns a French wait instruction with seconds", () => {
  const message = attenteEnvoi({
    message: "For security purposes, you can only request this after 30 seconds.",
  });
  assertEquals(message, "Trop de demandes. Réessayez dans 30 secondes.");
});

Deno.test("rate limit error code is recognized without a message match", () => {
  const message = attenteEnvoi({
    message: "over_email_send_rate_limit",
    code: "over_email_send_rate_limit",
  });
  assertEquals(message, MESSAGE_ATTENTE_ENVOI);
});

Deno.test("singular second is kept verbatim from GoTrue", () => {
  const message = attenteEnvoi({
    message: "For security purposes, you can only request this after 1 second.",
  });
  assertEquals(message, "Trop de demandes. Réessayez dans 1 seconde.");
});

Deno.test("other delivery errors do not become a wait notice", () => {
  const message = attenteEnvoi({
    message: "Invalid login credentials",
    code: "invalid_credentials",
  });
  assertEquals(message, null);
});