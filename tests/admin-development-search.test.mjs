import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";

const panel = readFileSync(
  new URL("../components/admin/panneau-developpement.tsx", import.meta.url),
  "utf8",
);

test("la recherche du développement filtre côté serveur et couvre toutes les pages", () => {
  assert.match(panel, /params\.set\("sites_q", rechercheAppliquee\)/);
  assert.match(panel, /setRechercheAppliquee\(recherche\.trim\(\)\)/);
  assert.match(panel, /setPage\(1\)/);
  assert.match(panel, /La recherche couvre tous les sites, pas seulement la page affichée/);
  assert.match(panel, /type="search"/);
});
