import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";

const lire = (chemin) => readFileSync(new URL(chemin, import.meta.url), "utf8");

const annonces = lire("../components/admin/panneau-annonces.tsx");
const clients = lire("../components/admin/panneau-clients.tsx");

test("annonces : avant la 1re reponse, stats=null et KPI « — », aucun zero calcule sur la prop", () => {
  // stats vient de la reponse serveur seule : releve===null => null, jamais
  // un recomptage de la prop `annonces` (qui affichait 0 avant lecture).
  assert.match(annonces, /const stats:\s*StatsAnnonces \| null = releve\?\.stats \?\? null;/);
  assert.doesNotMatch(annonces, /annonces\.filter\(/);
  assert.doesNotMatch(annonces, /total:\s*annonces\.length/);
  // Chaque KPI rend « — » tant que la valeur serveur est absente.
  assert.match(annonces, /valeur=\{stats\?\.total \?\? "—"\}/);
  assert.match(annonces, /valeur=\{stats\?\.en_cours \?\? "—"\}/);
  assert.match(annonces, /valeur=\{stats\?\.urgentes \?\? "—"\}/);
  // Le compteur d'en-tete suit la pagination serveur, pas la liste prop.
  assert.match(annonces, /compteur=\{pagination\?\.total \?\? "—"\}/);
  assert.doesNotMatch(annonces, /pagination\?\.total \?\? listeAffichee\.length/);
});

test("clients : KPI espaces « — » tant que pagination===null, nombre seulement apres lecture", () => {
  assert.match(clients, /valeur=\{pagination \? nombre\(espacesVus\.length\) : "—"\}/);
  assert.doesNotMatch(clients, /valeur=\{nombre\(espacesVus\.length\)\}/);
});
