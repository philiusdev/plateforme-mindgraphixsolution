import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";

const routeHealth = readFileSync(new URL("../app/api/health/route.ts", import.meta.url), "utf8");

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
