import assert from "node:assert/strict";
import test from "node:test";

process.env.MGS_API_URL = "https://api.test";

const { proxyAdmin } = await import("../lib/mgs-api/admin-proxy.ts");

function remplacerFetch(implementation) {
  const original = globalThis.fetch;
  globalThis.fetch = implementation;
  return () => {
    globalThis.fetch = original;
  };
}

test("le proxy relaie methode, query, corps et cookies", async () => {
  let capture = null;
  const restaurer = remplacerFetch(async (url, init) => {
    capture = { url: String(url), init };
    return Response.json(
      { error: { code: "DOUBLE_AUTHENTIFICATION_REQUISE", message: "Second facteur requis." } },
      { status: 403 },
    );
  });
  try {
    const reponse = await proxyAdmin(
      new Request("https://console.test/api/admin/sites/readiness?site_id=abc", {
        method: "POST",
        headers: {
          cookie: "session_token=abc",
          "content-type": "application/json",
          "x-forwarded-for": "203.0.113.9",
        },
        body: JSON.stringify({ offset: 2 }),
      }),
      { chemin: "/v1/admin/sites/readiness", search: "?site_id=abc" },
    );

    assert.equal(capture.url, "https://api.test/v1/admin/sites/readiness?site_id=abc");
    assert.equal(capture.init.method, "POST");
    assert.equal(capture.init.headers.get("cookie"), "session_token=abc");
    assert.equal(capture.init.headers.get("x-forwarded-for"), "203.0.113.9");
    assert.equal(capture.init.body, JSON.stringify({ offset: 2 }));
    assert.equal(reponse.status, 403);
    assert.deepEqual(await reponse.json(), {
      error: "Second facteur requis.",
      code: "DOUBLE_AUTHENTIFICATION_REQUISE",
    });
  } finally {
    restaurer();
  }
});

test("le proxy conserve la reponse JSON et recopie les cookies", async () => {
  const restaurer = remplacerFetch(async () => {
    const entetes = new Headers({
      "content-type": "application/json",
      "cache-control": "no-store, private",
    });
    entetes.append("set-cookie", "session_token=abc; Path=/; HttpOnly");
    return new Response(JSON.stringify({ ok: true, sites: 3 }), { status: 200, headers: entetes });
  });
  try {
    const reponse = await proxyAdmin(
      new Request("https://console.test/api/admin/sites/operations", { method: "GET" }),
      { chemin: "/v1/admin/sites/operations" },
    );
    assert.equal(reponse.status, 200);
    assert.deepEqual(await reponse.json(), { ok: true, sites: 3 });
    assert.equal(reponse.headers.get("cache-control"), "no-store, private");
    assert.match(reponse.headers.get("set-cookie"), /session_token=abc/);
  } finally {
    restaurer();
  }
});

async function relayer(corpsReponse, statut) {
  const restaurer = remplacerFetch(async () => Response.json(corpsReponse, { status: statut }));
  try {
    const reponse = await proxyAdmin(
      new Request("https://console.test/api/admin/test", { method: "GET" }),
      { chemin: "/v1/admin/test" },
    );
    return { status: reponse.status, corps: await reponse.json() };
  } finally {
    restaurer();
  }
}

test("le proxy lit les freres plats code/message/details (SAISIE_INVALIDE)", async () => {
  const { status, corps } = await relayer(
    {
      error: "Le nom est requis.",
      code: "SAISIE_INVALIDE",
      message: "Le nom est requis.",
      details: { champ: "name" },
    },
    400,
  );
  assert.equal(status, 400);
  assert.deepEqual(corps, {
    error: "Le nom est requis.",
    code: "SAISIE_INVALIDE",
    champ: "name",
    details: { champ: "name" },
  });
});

test("le proxy lit les freres plats d'une VALIDATION de schema (details tableau)", async () => {
  const details = [{ path: ["email"], message: "Adresse invalide." }];
  const { corps } = await relayer(
    { error: "La requete ne respecte pas le contrat.", code: "VALIDATION", message: "La requete ne respecte pas le contrat.", details },
    400,
  );
  assert.deepEqual(corps, {
    error: "La requete ne respecte pas le contrat.",
    code: "VALIDATION",
    details,
  });
});

test("le proxy complete l'enveloppe imbriquee par les freres top-level absents dans error", async () => {
  const { corps } = await relayer(
    {
      error: { code: "VALIDATION", message: "Adresse invalide." },
      code: "VALIDATION",
      message: "Adresse invalide.",
      details: { champ: "email" },
    },
    400,
  );
  assert.deepEqual(corps, {
    error: "Adresse invalide.",
    code: "VALIDATION",
    champ: "email",
    details: { champ: "email" },
  });
});

test("le proxy conserve INTERDIT tel quel dans le code relaie au navigateur", async () => {
  const { corps } = await relayer(
    { error: { code: "INTERDIT", message: "Droits insuffisants." } },
    403,
  );
  assert.deepEqual(corps, { error: "Droits insuffisants.", code: "INTERDIT" });
});

test("le proxy laisse passer les alias de succes sans les rejeter ni les retirer", async () => {
  const corpsSucces = {
    ok: true,
    devis: [{ number: "DEV-1", numero: "DEV-1", status: "envoye", statut: "envoye" }],
    factures: [{ number: "FAC-1", numero: "FAC-1", status: "emise", statut: "emise" }],
    pagination: { page: 1, taille: 20, total: 1, pages: 1 },
    espaces_page: { page: 1, taille: 20, total: 3, pages: 1 },
  };
  const { status, corps } = await relayer(corpsSucces, 200);
  assert.equal(status, 200);
  assert.deepEqual(corps, corpsSucces);
});

test("le proxy renvoie un corps brut sans le parser", async () => {
  const restaurer = remplacerFetch(async () =>
    new Response("site,statut\nun,ok\n", {
      status: 200,
      headers: { "content-type": "text/csv; charset=utf-8" },
    }),
  );
  try {
    const reponse = await proxyAdmin(
      new Request("https://console.test/api/admin/membres/export"),
      { chemin: "/v1/admin/membres/export", brut: true },
    );
    assert.equal(reponse.status, 200);
    assert.match(reponse.headers.get("content-type"), /text\/csv/);
    assert.equal(await reponse.text(), "site,statut\nun,ok\n");
  } finally {
    restaurer();
  }
});

test("une API injoignable devient un 503 lisible", async () => {
  const restaurer = remplacerFetch(async () => {
    throw new Error("reseau coupe");
  });
  try {
    const reponse = await proxyAdmin(
      new Request("https://console.test/api/admin/journal"),
      { chemin: "/v1/admin/journal" },
    );
    assert.equal(reponse.status, 503);
    assert.deepEqual(await reponse.json(), {
      error: "Le service d’administration est temporairement indisponible.",
    });
  } finally {
    restaurer();
  }
});

test("un GET sans corps ne relaie pas un content-type JSON", async () => {
  let capture = null;
  const restaurer = remplacerFetch(async (_url, init) => {
    capture = init;
    return Response.json({ ok: true });
  });
  try {
    await proxyAdmin(
      new Request("https://console.test/api/admin/sites/operations", {
        method: "GET",
        headers: { "content-type": "application/json" },
      }),
      { chemin: "/v1/admin/sites/operations" },
    );
    assert.equal(capture.headers.get("content-type"), null);
    assert.equal(capture.body, undefined);
  } finally {
    restaurer();
  }
});
