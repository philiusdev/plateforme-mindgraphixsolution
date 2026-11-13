import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";

const tableauDeBord = readFileSync(
  new URL("../components/admin-dashboard.tsx", import.meta.url),
  "utf8",
);
const panneauAgence = readFileSync(
  new URL("../components/admin-agency.tsx", import.meta.url),
  "utf8",
);

test("une absence d’offres reste distincte d’un catalogue réellement vide", () => {
  assert.match(tableauDeBord, /offres=\{dashboard\.offres\}/);
  assert.match(panneauAgence, /offres !== null \?/);
});

test("un catalogue indisponible annonce l’incertitude et relit sa section", () => {
  assert.match(tableauDeBord, /onReessayer=\{\(\) => void lire\(\["offres"\]\)\}/);
  assert.match(panneauAgence, /La configuration peut être absente ou la lecture a échoué/);
  assert.match(panneauAgence, /onClick=\{onReessayer\}/);
  assert.match(panneauAgence, /chargement=\{relecture\}/);
  assert.doesNotMatch(panneauAgence, /La migration <code>agency_catalog<\/code> n’est pas appliquée/);
});
