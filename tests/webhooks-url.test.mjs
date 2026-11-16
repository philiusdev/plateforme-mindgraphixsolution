import assert from "node:assert/strict";
import test from "node:test";

import {
  verifierDestinationWebhook,
  verifierUrlWebhook,
} from "../lib/webhooks/url.ts";

test("la validation litterale refuse les hotes internes, en clair et les identifiants", () => {
  for (const url of [
    "http://localhost/hook",
    "http://localhost./hook",
    "http://127.0.0.1/hook",
    "http://[::1]/hook",
    "http://[::ffff:127.0.0.1]/hook",
    "http://169.254.169.254/latest/meta-data",
    "http://example.test/hook",               // HTTPS uniquement
    "https://user:pass@example.test/hook",    // identifiants dans l'URL
    "https://10.0.0.4/hook",                  // IPv4 privees
    "https://172.16.0.9/hook",
    "https://192.168.0.12/hook",
    "https://[fd00::1]/hook",
    "https://[fe80::1]/hook",
    "https://app.internal/hook",              // domaine interne
    "file:///etc/passwd",
  ]) {
    assert.notEqual(verifierUrlWebhook(url), null, url);
  }
  assert.equal(verifierUrlWebhook("https://example.test/hook"), null);
  assert.equal(verifierUrlWebhook("https://8.8.8.8/hook"), null);
});

test("la resolution de destination bloque une IP interne sans DNS", async () => {
  assert.notEqual(await verifierDestinationWebhook("http://127.0.0.1/hook"), null);
  assert.notEqual(await verifierDestinationWebhook("https://127.0.0.1/hook"), null);
  assert.notEqual(await verifierDestinationWebhook("https://[::1]/hook"), null);
  assert.notEqual(
    await verifierDestinationWebhook("https://[::ffff:127.0.0.1]/hook"),
    null,
  );
  assert.equal(await verifierDestinationWebhook("https://8.8.8.8/hook"), null);
});
