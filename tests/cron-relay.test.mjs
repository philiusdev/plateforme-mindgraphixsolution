import test from "node:test";
import assert from "node:assert/strict";

process.env.CRON_SECRET = "secret-cron-console-de-test-123456";
process.env.MGS_CRON_SECRET = "secret-cron-mgs-de-test-123456";
process.env.MGS_API_URL = "https://mgs.exemple.test";

const { relayerCron } = await import("../lib/mgs-api/cron-relay.ts");

const URL_ENTRETIEN = "https://console.exemple.test/api/v1/maintenance";

function requete(headers = {}) {
  return new Request(URL_ENTRETIEN, { method: "GET", headers });
}

function horloge() {
  return `Bearer ${process.env.CRON_SECRET}`;
}

test("relayerCron refuse un appel sans secret Vercel", async () => {
  const reponse = await relayerCron(requete(), "/api/v1/maintenance");
  assert.equal(reponse.status, 401);
  assert.equal((await reponse.json()).code, "NON_AUTORISE");
});

test("relayerCron refuse un secret Vercel incorrect", async () => {
  const reponse = await relayerCron(
    requete({ authorization: "Bearer mauvais-secret" }),
    "/api/v1/maintenance",
  );
  assert.equal(reponse.status, 401);
});

test("relayerCron refuse quand MGS_CRON_SECRET manque", async () => {
  const sauvegarde = process.env.MGS_CRON_SECRET;
  delete process.env.MGS_CRON_SECRET;
  try {
    const reponse = await relayerCron(requete({ authorization: horloge() }), "/api/v1/maintenance");
    assert.equal(reponse.status, 503);
    assert.equal((await reponse.json()).code, "CRON_NON_CONFIGURE");
  } finally {
    process.env.MGS_CRON_SECRET = sauvegarde;
  }
});

test("relayerCron remplace l'autorisation et rend la reponse mgs telle quelle", async () => {
  const capture = {};
  const original = globalThis.fetch;
  globalThis.fetch = async (url, init) => {
    capture.url = String(url);
    capture.authorization = new Headers(init.headers).get("authorization");
    return Response.json(
      { ok: true, journaux_supprimes: 3 },
      { status: 200, headers: { "cache-control": "no-store" } },
    );
  };
  try {
    const reponse = await relayerCron(requete({ authorization: horloge() }), "/api/v1/maintenance");
    assert.equal(capture.url, "https://mgs.exemple.test/api/v1/maintenance");
    assert.equal(capture.authorization, `Bearer ${process.env.MGS_CRON_SECRET}`);
    assert.equal(reponse.status, 200);
    assert.deepEqual(await reponse.json(), { ok: true, journaux_supprimes: 3 });
    assert.equal(reponse.headers.get("cache-control"), "no-store");
  } finally {
    globalThis.fetch = original;
  }
});

test("relayerCron refuse un chemin hors /api/v1", async () => {
  const reponse = await relayerCron(requete({ authorization: horloge() }), "/admin");
  assert.equal(reponse.status, 500);
  assert.equal((await reponse.json()).code, "CHEMIN_INVALIDE");
});
