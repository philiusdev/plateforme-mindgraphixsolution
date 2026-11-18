import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";

const routeProvision = readFileSync(
  new URL("../app/api/admin/sites/provision/route.ts", import.meta.url),
  "utf8",
);
const routeDeploy = readFileSync(
  new URL("../app/api/admin/sites/deploy/route.ts", import.meta.url),
  "utf8",
);
const interfaceProvision = readFileSync(
  new URL("../components/admin/provisionner-site.tsx", import.meta.url),
  "utf8",
);

/*
 * Liaison au projet Vercel EXISTANT depuis le wizard « Nouveau client depuis
 * un dépôt ». Ces tests lisent le source : aucun réseau, aucune base.
 *
 * (a) le schéma zod accepte relier_vercel_projet (nom de projet Vercel existant) ;
 * (b) le wizard propose la case « Relier », cochée par défaut si un projet est
 *     détecté, et transmet le nom (pas d’identifiant) au provision ;
 * (c) la provision applique upsert=true aux variables d’env du projet existant
 *     via la fonction partagée du déploiement, et ne fabrique pas de projet.
 */

test("(a) le schéma zod du provision accepte relier_vercel_projet (nom de projet Vercel existant)", () => {
  assert.match(routeProvision, /relier_vercel_projet:/);
  assert.match(routeProvision, /relier_vercel_projet:\s*z\.string\(\)\.trim\(\)\.min\(1\)\.max\(100\)\.optional\(\)/);
});

test("(b) le wizard contient la case « Relier » cochée par défaut si un projet est détecté", () => {
  assert.match(interfaceProvision, /Relier au projet Vercel existant/);
  assert.match(interfaceProvision, /Relier automatiquement au projet Vercel/);
  // Cochée par défaut dès que l’analyse trouve un projet lié (repo == linked project).
  assert.match(interfaceProvision, /setRelierProjetVercel\([\s\S]{0,160}?rapport\.vercel\.statut === "lie"/);
  // Le payload signale la liaison au provision ; la plateforme connaît déjà
  // le mapping repo↔projet, elle reçoit le nom, jamais un identifiant neuf.
  assert.match(interfaceProvision, /relier_vercel_projet: analyseDepot\.vercel\.projet\.nom/);
});

test("(d) le wizard pre-remplit l’adresse depuis le projet Vercel lie, sans ecraser une saisie", () => {
  // L'adresse suit l'analyse, jamais au detriment d'un humain : elle n'ecrase
  // que ce que l'analyse a elle-meme rempli, ou un champ vide.
  assert.match(interfaceProvision, /adresseLiee/);
  assert.match(interfaceProvision, /!siteUrlTouche/);
  assert.match(interfaceProvision, /rapport\.vercel\.projet\?\.url/);
  assert.match(interfaceProvision, /siteUrlAuto && precedent === siteUrlAuto/);
  // Un humain qui tape sort du champ automatique : passes de gardees dans reinitialiserAnalyse.
  assert.match(interfaceProvision, /if \(!siteUrlTouche && siteUrlAuto\)/);
  // Le renommage d'un client ne redefinit pas l'URL d'un projet EXISTANT.
  assert.match(interfaceProvision, /if \(!modeDepotExistant\)[\s\S]{0,220}actualiserAdresseVercelPourNom/);
});

test("(c) la provision applique upsert=true aux variables d’env du projet existant", () => {
  // La provision réutilise la fonction partagée du déploiement, elle ne la copie pas.
  assert.match(routeProvision, /ecrireVariablesVercel\(liaisonVercel, liaisonVercel\.projetId/);
  assert.doesNotMatch(routeProvision, /function ecrireVariablesVercel/);
  assert.match(routeDeploy, /export async function ecrireVariablesVercel/);
  assert.match(routeDeploy, /\/v10\/projects\/\$\{projetId\}\/env\?upsert=true/);
  assert.match(routeDeploy, /upsert=true/);
  // Le projet existant n'est ni recréé ni renommé : aucune création côté Vercel.
  assert.doesNotMatch(routeProvision, /v11\/projects/);
  // Le provision renvoie la liaison, pas une création.
  assert.match(routeProvision, /via_projet_existant: true/);
  // La vérification du projet (et de sa liaison au dépôt) se fait AVANT toute écriture.
  const preflight = routeProvision.indexOf("for (const candidat of candidats)");
  const ecriture = routeProvision.indexOf("ecrireVariablesVercel(liaisonVercel");
  assert.notEqual(preflight, -1);
  assert.notEqual(ecriture, -1);
  assert.ok(preflight < ecriture);
});
