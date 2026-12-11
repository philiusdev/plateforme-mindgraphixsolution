import assert from "node:assert/strict";
import test from "node:test";

import { proxySite } from "../lib/mgs-api/site-proxy.ts";

/** Le relais ne doit ni perdre la cle de site, ni reecrire le contrat. */
test("proxySite relaie la cle, le corps, la query et la reponse", async () => {
  const original = globalThis.fetch;
  let capture;
  globalThis.fetch = async (url, init) => {
    capture = { url: String(url), init };
    return new Response(JSON.stringify({ ok: true }), {
      status: 202,
      headers: { "content-type": "application/json", etag: '"empreinte"' },
    });
  };
  try {
    const requete = new Request("https://console.test/api/v1/activity?site=1", {
      method: "POST",
      headers: {
        "x-site-key": "cle-de-site",
        authorization: "Bearer secret-de-site",
        "content-type": "application/json",
      },
      body: JSON.stringify({ events: [] }),
    });

    const reponse = await proxySite(requete, "/api/v1/activity");

    assert.equal(capture.url, "http://localhost:4000/api/v1/activity?site=1");
    assert.equal(capture.init.method, "POST");
    assert.equal(capture.init.headers.get("x-site-key"), "cle-de-site");
    assert.equal(capture.init.headers.get("authorization"), "Bearer secret-de-site");
    assert.equal(capture.init.body, '{"events":[]}');
    assert.equal(reponse.status, 202);
    assert.equal(reponse.headers.get("etag"), '"empreinte"');
    assert.deepEqual(await reponse.json(), { ok: true });
  } finally {
    globalThis.fetch = original;
  }
});

test("proxySite ne relaie pas un Set-Cookie de l'API", async () => {
  const original = globalThis.fetch;
  globalThis.fetch = async () =>
    new Response("{}", {
      status: 200,
      headers: { "content-type": "application/json", "set-cookie": "session=secret" },
    });
  try {
    const reponse = await proxySite(
      new Request("https://console.test/api/v1/agency"),
      "/api/v1/agency",
    );
    assert.equal(reponse.headers.get("set-cookie"), null);
  } finally {
    globalThis.fetch = original;
  }
});

test("proxySite rend un 503 explicite quand mgs-vps est injoignable", async () => {
  const original = globalThis.fetch;
  globalThis.fetch = async () => {
    throw new Error("reseau indisponible");
  };
  try {
    const reponse = await proxySite(
      new Request("https://console.test/api/v1/agency"),
      "/api/v1/agency",
    );
    assert.equal(reponse.status, 503);
    assert.deepEqual(await reponse.json(), { error: "Service momentanément indisponible" });
  } finally {
    globalThis.fetch = original;
  }
});

test("proxySite refuse un chemin hors des API mgs (/api/v1 et /v1)", async () => {
  const reponse = await proxySite(
    new Request("https://console.test/api/v1/agency"),
    "/admin/platform-admins",
  );
  assert.equal(reponse.status, 500);
});
