import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";

process.env.MGS_API_URL = "https://api.test";

const { proxyAdmin } = await import("../lib/mgs-api/admin-proxy.ts");
const lire = (chemin) => readFileSync(new URL(chemin, import.meta.url), "utf8");
const route = lire("../app/api/admin/agency/contrats/[id]/signature/route.ts");

function remplacerFetch(implementation) {
  const original = globalThis.fetch;
  globalThis.fetch = implementation;
  return () => {
    globalThis.fetch = original;
  };
}

test("relais signature : GET protégé vers le chemin MGS exact, réponse standard sans brut", () => {
  assert.match(route, /export async function GET\(/);
  assert.doesNotMatch(route, /export async function (POST|PATCH|PUT|DELETE)\(/);
  assert.match(route, /requirePlatformPermission\(request, "agency\.view"\)/);
  assert.match(
    route,
    /proxyAdmin\(request, \{\s+chemin: `\/v1\/admin\/agency\/contrats\/\$\{encodeURIComponent\(id\)\}\/signature`,\s+\}\)/,
  );
  assert.ok(route.indexOf('requirePlatformPermission(request, "agency.view")') < route.indexOf("await context.params"));
  assert.doesNotMatch(route, /\bbrut\s*:/);
  assert.doesNotMatch(route, /getAdminClient|supabase|journaliserAction/);
});

test("relais standard : le flux image privé garde MIME et disposition sans mise en tampon forcée", async () => {
  const octets = new Uint8Array([0x89, 0x50, 0x4e, 0x47]);
  let capture = null;
  const restaurer = remplacerFetch(async (url, init) => {
    capture = { url: String(url), init };
    return new Response(octets, {
      status: 200,
      headers: {
        "content-type": "image/png",
        "content-disposition": "inline; filename=signature.png",
        "content-length": "4",
      },
    });
  });
  try {
    const reponse = await proxyAdmin(
      new Request("https://console.test/api/admin/agency/contrats/id%2Fprive/signature"),
      { chemin: "/v1/admin/agency/contrats/id%2Fprive/signature" },
    );
    assert.equal(capture.url, "https://api.test/v1/admin/agency/contrats/id%2Fprive/signature");
    assert.equal(capture.init.method, "GET");
    assert.equal(reponse.status, 200);
    assert.equal(reponse.headers.get("content-type"), "image/png");
    assert.equal(reponse.headers.get("content-disposition"), "inline; filename=signature.png");
    assert.equal(reponse.headers.get("cache-control"), "no-store, private");
    assert.equal(reponse.headers.has("content-length"), false);
    assert.deepEqual(new Uint8Array(await reponse.arrayBuffer()), octets);
  } finally {
    restaurer();
  }
});
