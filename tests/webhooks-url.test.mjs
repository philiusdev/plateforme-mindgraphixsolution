import assert from "node:assert/strict";
import test from "node:test";

import {
  estIpv4Privee,
  estIpv6Privee,
  verifierDestinationWebhook,
  verifierUrlWebhook,
} from "../lib/webhooks/url.ts";

test("les plages IPv4 et IPv6 internes sont reconnues", () => {
  for (const adresse of ["127.0.0.1", "10.1.2.3", "172.16.0.1", "192.168.1.1", "169.254.169.254"]) {
    assert.equal(estIpv4Privee(adresse), true, adresse);
  }
  for (const adresse of ["[::1]", "fd00::1", "fe80::1", "[::ffff:127.0.0.1]", "[::ffff:7f00:1]"]) {
    assert.equal(estIpv6Privee(adresse), true, adresse);
  }
  assert.equal(estIpv4Privee("8.8.8.8"), false);
  assert.equal(estIpv6Privee("[2001:4860:4860::8888]"), false);
});

test("la validation litterale refuse les hotes internes et les identifiants", () => {
  for (const url of [
    "http://localhost/hook",
    "http://localhost./hook",
    "http://127.0.0.1/hook",
    "http://[::1]/hook",
    "http://[::ffff:127.0.0.1]/hook",
    "http://169.254.169.254/latest/meta-data",
    "https://user:pass@example.test/hook",
    "file:///etc/passwd",
  ]) {
    assert.notEqual(verifierUrlWebhook(url), null, url);
  }
  assert.equal(verifierUrlWebhook("https://example.test/hook"), null);
});

test("la resolution de destination bloque une IP interne sans DNS", async () => {
  assert.notEqual(await verifierDestinationWebhook("http://127.0.0.1/hook"), null);
  assert.notEqual(await verifierDestinationWebhook("http://[::1]/hook"), null);
  assert.notEqual(
    await verifierDestinationWebhook("http://[::ffff:127.0.0.1]/hook"),
    null,
  );
  assert.equal(await verifierDestinationWebhook("https://8.8.8.8/hook"), null);
});
