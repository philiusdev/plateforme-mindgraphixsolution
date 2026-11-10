import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";

const tableauDeBord = readFileSync(
  new URL("../components/admin-dashboard.tsx", import.meta.url),
  "utf8",
);
const panneauDemandes = readFileSync(
  new URL("../components/admin/panneau-demandes.tsx", import.meta.url),
  "utf8",
);

test("les erreurs partielles des deux files atteignent leurs panneaux et peuvent être relancées", () => {
  assert.match(tableauDeBord, /typeof dashboard\.leads\.erreur === "string"/);
  assert.match(tableauDeBord, /typeof dashboard\.tickets\.erreur === "string"/);
  assert.match(tableauDeBord, /onReessayerDevis=\{\(\) => void lire\(\["leads"\]\)\}/);
  assert.match(tableauDeBord, /onReessayerTickets=\{\(\) => void lire\(\["tickets"\]\)\}/);
  assert.match(panneauDemandes, /erreurDevis \? \([\s\S]*?Réessayer la lecture/);
  assert.match(panneauDemandes, /erreurTickets \? \([\s\S]*?Réessayer la lecture/);
});

test("une erreur de file ne se transforme pas en état vide", () => {
  assert.match(panneauDemandes, /!chargement && !erreurDevis && !devisAffiches\.length/);
  assert.match(panneauDemandes, /!chargement && !erreurTickets && !ticketsAffiches\.length/);
});

test("une erreur de lecture des espaces destinataires peut être relancée", () => {
  assert.match(panneauDemandes, /erreurEspaces \? \(\s*<div className="notice error" role="alert">/);
  assert.match(panneauDemandes, /Réessayer la lecture des espaces/);
  assert.match(panneauDemandes, /setTentativeEspaces\(\(courante\) => courante \+ 1\)/);
});
