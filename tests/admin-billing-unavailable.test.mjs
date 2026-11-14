import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";

const tableauDeBord = readFileSync(
  new URL("../components/admin-dashboard.tsx", import.meta.url),
  "utf8",
);
const panneauFacturation = readFileSync(
  new URL("../components/admin/panneau-facturation.tsx", import.meta.url),
  "utf8",
);
const panneauBilling = readFileSync(
  new URL("../components/admin-billing.tsx", import.meta.url),
  "utf8",
);

test("les valeurs financières indisponibles ne sont pas présentées comme des zéros", () => {
  assert.match(panneauFacturation, /const facturationDisponible = facturation\?\.disponible === true/);
  assert.match(panneauFacturation, /valeur=\{facturationDisponible \? montant\(facturation\.revenu_mensuel_cents/);
  assert.match(panneauFacturation, /facturesImpayees = facturationDisponible \?/);
});

test("la facturation indisponible annonce l'incertitude et propose une vraie nouvelle lecture", () => {
  assert.match(tableauDeBord, /onReessayer=\{\(\) => void lire\(\["billing"\]\)\}/);
  assert.match(panneauBilling, /Les données de facturation sont indisponibles/);
  assert.match(panneauBilling, /onClick=\{onReessayer\}/);
  assert.doesNotMatch(panneauBilling, /202609290010_billing\.sql/);
});

test("une erreur de lecture des espaces reste distincte et peut être relancée", () => {
  assert.match(panneauFacturation, /erreurEspaces \? \(/);
  assert.match(panneauFacturation, /Réessayer les espaces/);
  assert.match(tableauDeBord, /onReessayerEspaces=\{\(\) => void lire\(\["tenants"\]\)\}/);
});
