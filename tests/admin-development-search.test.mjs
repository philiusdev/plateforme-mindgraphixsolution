import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";

const panel = readFileSync(
  new URL("../components/admin/panneau-developpement.tsx", import.meta.url),
  "utf8",
);
const panelStyles = readFileSync(
  new URL("../components/admin/panneau-developpement.module.css", import.meta.url),
  "utf8",
);
const comptes = readFileSync(
  new URL("../components/admin/comptes-fournisseurs.tsx", import.meta.url),
  "utf8",
);
const comptesStyles = readFileSync(
  new URL("../components/admin/comptes-fournisseurs.module.css", import.meta.url),
  "utf8",
);

test("la recherche du développement filtre côté serveur et couvre toutes les pages", () => {
  assert.match(panel, /params\.set\("sites_q", rechercheAppliquee\)/);
  assert.match(panel, /setRechercheAppliquee\(recherche\.trim\(\)\)/);
  assert.match(panel, /setPage\(1\)/);
  assert.match(panel, /La recherche couvre tous les sites, pas seulement la page affichée/);
  assert.match(panel, /type="search"/);
});

test("les réglages de connexion sont repliés et les sections ont des onglets de style dépôt", () => {
  assert.match(comptes, /<details className=\{styles\.configurationDetails\}>/);
  assert.match(comptes, /<strong>Connexions et paramètres<\/strong>/);
  assert.match(comptes, /Gérer les comptes/);
  assert.match(comptesStyles, /\.configurationDetails\[open\]/);
  assert.match(panel, /className=\{`\$\{styles\.vues\} tabs`\}/);
  assert.match(panel, /aria-label="Sections du développement"/);
  assert.match(panelStyles, /\.vues button\.active/);
});
