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
const inventaire = readFileSync(
  new URL("../components/admin/inventaire-fournisseurs.tsx", import.meta.url),
  "utf8",
);

test("la recherche du développement filtre côté serveur et couvre toutes les pages", () => {
  assert.match(panel, /params\.set\("sites_q", rechercheAppliquee\)/);
  assert.match(panel, /setRechercheAppliquee\(recherche\.trim\(\)\)/);
  assert.match(panel, /setPage\(1\)/);
  assert.match(panel, /La recherche couvre tous les sites, pas seulement la page affichée/);
  assert.match(panel, /type="search"/);
});

test("les comptes et inventaires sont séparés des opérations par site", () => {
  assert.match(comptes, /<details className=\{styles\.configurationDetails\}>/);
  assert.match(comptes, /<strong>Connexions et paramètres<\/strong>/);
  assert.match(comptes, /Gérer les comptes/);
  assert.match(comptesStyles, /\.configurationDetails\[open\]/);
  assert.match(panel, /className=\{`\$\{styles\.vues\} tabs`\}/);
  assert.match(panel, /aria-label="Vue du développement"/);
  assert.match(panel, /Vue d’ensemble/);
  assert.match(panel, /NavigationFournisseur fournisseur="github"/);
  assert.match(panel, /NavigationFournisseur fournisseur="vercel"/);
  assert.match(panel, /vueGitHub === "comptes"/);
  assert.match(panel, /vueGitHub === "plateforme"/);
  assert.match(panel, /vueVercel === "comptes"/);
  assert.match(panel, /vueVercel === "plateforme"/);
  assert.match(panel, /\{afficherSupabase && \(/);
  assert.match(panel, /\{afficherRechercheSites &&/);
  assert.match(panelStyles, /\.vues button\.active/);
  assert.match(panelStyles, /\.contexteVue/);
  assert.match(inventaire, /if \(afficherGithub\) void chargerGithub/);
  assert.match(inventaire, /if \(afficherVercel\) void chargerVercel/);
});

test("la création de site reste disponible depuis le développement via le parcours client existant", () => {
  assert.match(panel, /canProvisionSites && \([\s\S]*?<Bouton\s+variante="primary"[\s\S]*?Créer un site client/);
  assert.match(panel, /<ProvisionnerSite[\s\S]*?onProvisioned={actualiser}[\s\S]*?confirmer={confirmer}/);
});
