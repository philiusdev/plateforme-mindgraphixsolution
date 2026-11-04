import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import test from "node:test";

test("le centre de contrôle utilise le diagnostic universel, filtre et actualise les sites", async () => {
  const dashboard = await readFile(
    new URL("../components/admin/sante-plateforme.tsx", import.meta.url),
    "utf8",
  );

  assert.match(dashboard, /\/api\/admin\/sites\/readiness\?offset=/);
  assert.match(dashboard, /type="search"/);
  assert.match(dashboard, /setStatutFiltre\("indisponible"\)/);
  assert.match(dashboard, /document\.visibilityState === "visible"/);
  assert.match(dashboard, /Ouvrir le site/);
  assert.match(dashboard, /recontrolerSite\(site\.site_id\)/);
  assert.match(dashboard, /Exporter la sélection en CSV/);
  assert.ok(dashboard.includes("const sur = /^[\\t\\r ]*[=+\\-@]/.test(value)"));
  assert.doesNotMatch(dashboard, /royal-shop\/readiness|Royal Shop/);
});

test("la route de santé accepte un recontrôle unitaire avec un identifiant borné", async () => {
  const route = await readFile(
    new URL("../app/api/admin/sites/readiness/route.ts", import.meta.url),
    "utf8",
  );

  assert.match(route, /searchParams\.get\("site_id"\)/);
  assert.match(route, /requete = requete\.eq\("id", siteId\)/);
  assert.match(route, /L’identifiant du site est invalide/);
});
