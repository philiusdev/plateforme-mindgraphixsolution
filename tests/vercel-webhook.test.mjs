import assert from "node:assert/strict";
import test from "node:test";
import { createHmac } from "node:crypto";

import {
  normaliserEvenementDeploiementVercel,
  verifierSignatureWebhookVercel,
} from "../lib/vercel-webhook.ts";

const secret = "secret-webhook-vercel-de-test-avec-plus-de-32-octets";

function webhook(type = "deployment.ready") {
  return {
    id: "evt_123",
    type,
    createdAt: 1_800_000_000_000,
    payload: {
      project: { id: "prj_123" },
      deployment: { id: "dpl_123", target: "production" },
    },
  };
}

test("la signature Vercel SHA-1 exige le corps brut et une cle suffisante", () => {
  const rawBody = Buffer.from(JSON.stringify(webhook()));
  const signature = createHmac("sha1", secret).update(rawBody).digest("hex");

  assert.equal(verifierSignatureWebhookVercel(secret, rawBody, signature), true);
  assert.equal(verifierSignatureWebhookVercel(secret, Buffer.concat([rawBody, Buffer.from(" ")]), signature), false);
  assert.equal(verifierSignatureWebhookVercel(secret, rawBody, "0".repeat(40)), false);
  assert.equal(verifierSignatureWebhookVercel("short", rawBody, signature), false);
});

test("les evenements connus sont normalises sans conserver le payload complet", () => {
  const resultat = normaliserEvenementDeploiementVercel(webhook());

  assert.equal(resultat.type, "deployment");
  if (resultat.type !== "deployment") return;
  assert.deepEqual(resultat.event, {
    event_id: "evt_123",
    event_type: "deployment.ready",
    project_id: "prj_123",
    deployment_id: "dpl_123",
    status: "ready",
    target: "production",
    created_at: "2027-01-15T08:00:00.000Z",
  });
});

test("les etats de deploiement sont traduits et les types inconnus ignores", () => {
  assert.equal(normaliserEvenementDeploiementVercel(webhook("deployment.created")).type, "deployment");
  assert.equal(normaliserEvenementDeploiementVercel(webhook("deployment.error")).type, "deployment");
  assert.equal(normaliserEvenementDeploiementVercel(webhook("deployment.canceled")).type, "deployment");
  assert.deepEqual(normaliserEvenementDeploiementVercel(webhook("project.created")), { type: "ignore" });
});

test("les donnees d'identite ou de date invalides ne sont pas acceptees", () => {
  assert.deepEqual(
    normaliserEvenementDeploiementVercel({ ...webhook(), payload: { project: {}, deployment: {} } }),
    { type: "invalid" },
  );
  assert.deepEqual(
    normaliserEvenementDeploiementVercel({ ...webhook(), createdAt: Number.MAX_SAFE_INTEGER }),
    { type: "invalid" },
  );
});

test("une cible de deploiement trop longue est rejetee plutot que tronquee", () => {
  const evenement = webhook();
  evenement.payload.deployment.target = "x".repeat(41);

  assert.deepEqual(normaliserEvenementDeploiementVercel(evenement), { type: "invalid" });
});

test("la route console relaie le corps brut signe a la reception mgs apres verification", async () => {
  const { readFileSync } = await import("node:fs");
  const route = readFileSync(new URL("../app/api/webhooks/vercel/route.ts", import.meta.url), "utf8");
  assert.match(route, /appelMgs\("\/v1\/webhooks\/vercel"/);
  assert.match(route, /"x-vercel-signature": request\.headers\.get\("x-vercel-signature"\)/);
  assert.match(route, /body: new Uint8Array\(rawBody\)/);
  assert.match(route, /RECEPTION_MGS_INDISPONIBLE/);
  assert.match(route, /RECEPTION_MGS_REFUSEE/);
  // Les types ignores et les evenements invalides ne sont jamais relayes.
  assert.match(route, /evenement\.type === "ignore"[\s\S]{0,120}return reponse\(\{ received: true, ignored: true \}, 202\)/);
});
