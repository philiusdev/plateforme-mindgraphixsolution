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

test("une erreur de chargement conserve les données précédentes du même filtre et permet de réessayer", () => {
  assert.match(panel, /if \(result\.pagination\) \{\s*setRows\(result\.rows\);/);
  assert.match(panel, /setCleDernieresDonnees\(`\$\{page\}:\$\{taillePage\}:\$\{rechercheAppliquee\}`\)/);
  assert.match(panel, /rows\.length > 0 && cleDernieresDonnees === cleRequete/);
  assert.match(panel, /Les dernières données chargées pour ces filtres restent affichées\./);
  assert.match(panel, /onClick=\{actualiser\} disabled=\{loading\}>\s*Réessayer/);
});

test("les réglages de connexion restent lisibles et les sections suivent le style dépôt", () => {
  assert.match(comptes, /<dl className=\{styles\.details\}>/);
  assert.match(comptes, /Reliez vos propres comptes GitHub et Vercel/);
  assert.match(comptes, /Connecter \$\{NOM_FOURNISSEUR\[provider\]\}/);
  assert.match(comptesStyles, /\.details/);
  assert.match(panel, /className=\{`\$\{styles\.vues\} tabs`\}/);
  assert.match(panel, /aria-label="Sections du développement"/);
  assert.match(panelStyles, /\.vues button\.active/);
});
