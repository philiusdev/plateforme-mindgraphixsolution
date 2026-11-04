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
  assert.doesNotMatch(dashboard, /royal-shop\/readiness|Royal Shop/);
});
