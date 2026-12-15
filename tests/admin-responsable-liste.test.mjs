import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";

const panneauDemandes = readFileSync(
  new URL("../components/admin/panneau-demandes.tsx", import.meta.url),
  "utf8",
);

test("la liste des administrateurs est chargee une fois, de facon defensive", () => {
  assert.match(panneauDemandes, /fetch\("\/api\/admin\/registre", \{ cache: "no-store", signal: controleur\.signal \}\)/);
  assert.match(panneauDemandes, /if \(!reponse\.ok\) \{\s*throw new Error\(\s*reponse\.status === 401 \? MESSAGE_SESSION_EXPIREE/);
  assert.match(panneauDemandes, /setAdministrateurs\(\[\]\)/);
  assert.match(panneauDemandes, /setRegistreIndisponible\(true\)/);
});

test("l'affectation devient un select avec « Non attribué » et les administrateurs tries", () => {
  assert.match(panneauDemandes, /<option value="">Non attribué<\/option>/);
  assert.match(panneauDemandes, /optionsAffectation\(/);
  assert.doesNotMatch(panneauDemandes, /placeholder="Non attribué"/);
});

test("une attribution heritee absente de la liste reste une option", () => {
  assert.match(panneauDemandes, /function optionsAffectation\(valeurActuelle: string, administrateurs: string\[\], responsablesTickets: string\[\]\)/);
  assert.match(panneauDemandes, /!base\.includes\(valeurActuelle\)/);
});

test("le filtre Responsable est l'union triee du registre et des tickets", () => {
  assert.match(panneauDemandes, /const responsablesFiltre = \[\.\.\.new Set\(\[\.\.\.administrateurs, \.\.\.responsablesTickets\]\)\]/);
  assert.match(panneauDemandes, /responsablesFiltre\.map\(\(responsable\) =>/);
});

test("registre illisible : note visible, jamais un champ mort", () => {
  assert.match(panneauDemandes, /registreIndisponible \?[\s\S]*?Liste des administrateurs indisponible/);
});
