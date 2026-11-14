import assert from "node:assert/strict";
import test from "node:test";

import {
  verifierUrlPubliqueAccessible,
  verifierUrlPubliqueSuspendue,
} from "../lib/site-public-verification.ts";

test("la vérification publique refuse les adresses privées et les ports arbitraires", async () => {
  const localhost = await verifierUrlPubliqueSuspendue("http://127.0.0.1");
  assert.equal(localhost.verifie, false);
  assert.equal(localhost.status, null);
  assert.match(localhost.detail, /adresse publique/);

  const port = await verifierUrlPubliqueAccessible("http://8.8.8.8:8080");
  assert.equal(port.verifie, false);
  assert.match(port.detail, /ports HTTP et HTTPS standards/);
});

test("la vérification publique n'accepte que les URL HTTP(S) sans identifiants intégrés", async () => {
  const credentials = await verifierUrlPubliqueSuspendue("https://user:password@example.com");
  assert.equal(credentials.verifie, false);
  assert.match(credentials.detail, /identifiants intégrés/);

  const protocol = await verifierUrlPubliqueAccessible("ftp://example.com");
  assert.equal(protocol.verifie, false);
  assert.match(protocol.detail, /HTTP ou HTTPS/);
});
