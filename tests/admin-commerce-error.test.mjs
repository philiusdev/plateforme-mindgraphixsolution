import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";

const tableauDeBord = readFileSync(
  new URL("../components/admin-dashboard.tsx", import.meta.url),
  "utf8",
);
const panneauCommerce = readFileSync(
  new URL("../components/admin/panneau-commerce.tsx", import.meta.url),
  "utf8",
);

test("une erreur de lecture du commerce atteint le panneau et peut être relancée", () => {
  assert.match(tableauDeBord, /typeof dashboard\.commerce\.erreur === "string"/);
  assert.match(tableauDeBord, /erreurLecture=\{erreurCommerce\}/);
  assert.match(tableauDeBord, /onReessayer=\{\(\) => void lire\(\["commerce"\]\)\}/);
  assert.match(panneauCommerce, /<div className="notice error" role="alert">/);
  assert.match(panneauCommerce, /Réessayer la lecture/);
});

test("une liste vide n'est pas présentée comme un catalogue vide si sa lecture a échoué", () => {
  assert.match(
    panneauCommerce,
    /!chargement && !erreurLecture && !erreurEspaces && !boutiques\.length/,
  );
  assert.match(panneauCommerce, /"Aucune boutique à afficher\."/);
});

test("une erreur des espaces destinataires est visible et peut être relancée séparément", () => {
  assert.match(panneauCommerce, /erreurEspaces \? \(/);
  assert.match(panneauCommerce, /Cette erreur concerne les filtres d’espaces/);
  assert.match(panneauCommerce, /Réessayer les espaces/);
  assert.match(tableauDeBord, /onReessayerEspaces=\{\(\) => void lire\(\["tenants"\]\)\}/);
});
