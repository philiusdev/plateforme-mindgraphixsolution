import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";

const tableauDeBord = readFileSync(
  new URL("../components/admin-dashboard.tsx", import.meta.url),
  "utf8",
);
const panneauSites = readFileSync(
  new URL("../components/admin/tableau-sites.tsx", import.meta.url),
  "utf8",
);

test("une erreur partielle de lecture des sites atteint le panneau et peut être relancée", () => {
  assert.match(tableauDeBord, /typeof dashboard\.sites\.erreur === "string"/);
  assert.match(tableauDeBord, /erreurSites=\{erreurSites\}/);
  assert.match(tableauDeBord, /onReessayerSites=\{\(\) => void lire\(\["sites"\]\)\}/);
  assert.match(panneauSites, /<div className="notice error" role="alert">/);
  assert.match(panneauSites, /Réessayer la lecture/);
});

test("une erreur de lecture des sites ne devient pas un état vide", () => {
  assert.match(panneauSites, /sites\.length === 0 && erreurSites \? null/);
});
