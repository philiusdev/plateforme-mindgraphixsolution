import assert from "node:assert/strict";
import test from "node:test";
import { createHmac, randomUUID } from "node:crypto";

import {
  FICHIERS_MAX,
  TAILLE_SNAPSHOT_MAX,
  cheminProjetValide,
  validerRequeteExecution,
  verifierSignature,
} from "./policy.mjs";

const SITE_ID = "11111111-1111-4111-8111-111111111111";
const TENANT_ID = "22222222-2222-4222-8222-222222222222";

function requete() {
  return {
    site_id: SITE_ID,
    tenant_id: TENANT_ID,
    command: "npm",
    args: ["test"],
    files: [{ path: "package.json", content: "{\"scripts\":{\"test\":\"node --test\"}}" }],
  };
}

test("les commandes non autorisees, les arguments systeme et les fichiers sensibles sont refuses", () => {
  assert.equal(validerRequeteExecution({ ...requete(), command: "sh" }).ok, false);
  // Les arguments sont transmis directement a Docker sans interpretation par un shell.
  assert.equal(validerRequeteExecution({ ...requete(), args: ["test", "&&", "id"] }).ok, true);
  assert.equal(validerRequeteExecution({ ...requete(), args: ["--prefix", "/etc"] }).ok, false);
  assert.equal(validerRequeteExecution({ ...requete(), files: [{ path: ".env.production", content: "x" }] }).ok, false);
  assert.equal(validerRequeteExecution({ ...requete(), files: [{ path: "src/database-secret.ts", content: "x" }] }).ok, false);
});

test("les chemins de snapshot bloquent traversal, liens Windows et noms secrets", () => {
  assert.equal(cheminProjetValide("src/app.ts"), true);
  assert.equal(cheminProjetValide("../../etc/passwd"), false);
  assert.equal(cheminProjetValide("src\\app.ts"), false);
  assert.equal(cheminProjetValide("secrets.json"), false);
  assert.equal(cheminProjetValide("src/database-secret.ts"), false);
});

test("le snapshot est borne en taille, nombre et unicite des chemins", () => {
  assert.equal(validerRequeteExecution({
    ...requete(),
    files: [{ path: "large.txt", content: "x".repeat(TAILLE_SNAPSHOT_MAX + 1) }],
  }).ok, false);
  assert.equal(validerRequeteExecution({
    ...requete(),
    files: Array.from({ length: FICHIERS_MAX + 1 }, (_, index) => ({
      path: `src/${index}.ts`,
      content: "",
    })),
  }).ok, false);
  assert.equal(validerRequeteExecution({
    ...requete(),
    files: [{ path: "a.txt", content: "" }, { path: "a.txt", content: "" }],
  }).ok, false);
});

test("les signatures HMAC rejettent expiration, replay invalide et mauvais contenu", () => {
  const secret = "secret-test-tres-long-pour-hmac-32-octets";
  const timestamp = String(Date.now());
  const nonce = randomUUID();
  const rawBody = JSON.stringify(requete());
  const signature = createHmac("sha256", secret)
    .update(`${timestamp}.${nonce}.${rawBody}`)
    .digest("hex");

  assert.equal(verifierSignature({ secret, timestamp, nonce, rawBody, signature }), true);
  assert.equal(verifierSignature({ secret, timestamp, nonce, rawBody: `${rawBody} `, signature }), false);
  assert.equal(verifierSignature({
    secret,
    timestamp: String(Date.now() - 120_000),
    nonce: randomUUID(),
    rawBody,
    signature,
  }), false);
  assert.equal(verifierSignature({ secret: "short", timestamp, nonce, rawBody, signature }), false);
});
