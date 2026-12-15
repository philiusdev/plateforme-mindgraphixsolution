import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";

const tableauDeBord = readFileSync(
  new URL("../components/admin-dashboard.tsx", import.meta.url),
  "utf8",
);
const onglets = readFileSync(
  new URL("../components/admin/onglets-plateforme.tsx", import.meta.url),
  "utf8",
);
const composantTabs = readFileSync(
  new URL("../components/ui/tabs.tsx", import.meta.url),
  "utf8",
);

test("les reglages plateforme et le registre ont des vues distinctes sous l'onglet existant", () => {
  assert.match(tableauDeBord, /<OngletsPlateforme relecture=\{relecturePanneau\} \/>/);
  assert.match(onglets, /useState<VuePlateforme>\("acces"\)/);
  assert.match(onglets, /label: "Accès plateforme"/);
  assert.match(onglets, /label: "Paramètres plateforme"/);
  assert.match(onglets, /keepMounted/);
});

test("les sous-vues masquees restent montees pour conserver les saisies", () => {
  assert.match(composantTabs, /keepMounted[\s\S]*?actifs\.map/);
  assert.match(composantTabs, /hidden={!actif}/);
});
