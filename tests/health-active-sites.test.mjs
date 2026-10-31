import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";

const routeHealth = readFileSync(new URL("../app/api/health/route.ts", import.meta.url), "utf8");
const disponibilite = readFileSync(new URL("../lib/site-availability.ts", import.meta.url), "utf8");

test("une lenteur isolée ne suffit pas à déclarer un site injoignable", () => {
  assert.match(disponibilite, /const DELAI_TENTATIVE_PROBE_MS = 4000/);
  assert.match(disponibilite, /const DELAI_CONFIRMATION_PROBE_MS = 250/);

  const premierGet = disponibilite.indexOf('await demander("GET")');
  const getDeConfirmation = disponibilite.indexOf('await demander("GET")', premierGet + 1);
  assert.notEqual(premierGet, -1);
  assert.notEqual(getDeConfirmation, -1);
  assert.ok(
    getDeConfirmation > premierGet,
    "un GET de confirmation doit précéder le verdict « injoignable »",
  );
});

test("les sites archives sont exclus des sondes et du comptage de santé", () => {
  assert.match(
    routeHealth,
    /from\("sites"\)\.select\("id,url,probed_at,reachable,last_seen_at"\)\.is\("archived_at", null\)\.limit\(200\)/,
  );
  assert.match(
    routeHealth,
    /from\("sites"\)\.select\("id", \{ count: "exact", head: true \}\)\.is\("archived_at", null\)/,
  );
});
