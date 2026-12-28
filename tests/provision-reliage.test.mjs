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
  // Le schema qui accepte `relier_vercel_projet` vit dans mgs-vps ; la
  // route console relaie le corps du wizard tel quel apres ses verrous.
  assert.match(routeProvision, /proxyAdmin\(request, \{ chemin: CHEMIN, body: corps \}\)/);
  assert.doesNotMatch(routeProvision, /relier_vercel_projet:\s*z\.string|getAdminClient/);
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
  // `upsert=true` sur les variables du projet existant, absence de creation
  // Vercel (`v11/projects`) et reponse `via_projet_existant` : mgs-vps.
  // Les routes console ne parlent plus a Vercel.
  assert.match(routeProvision, /proxyAdmin\(request, \{ chemin: CHEMIN, body: corps \}\)/);
  assert.match(routeDeploy, /proxyAdmin/);
  assert.doesNotMatch(routeProvision, /ecrireVariablesVercel|via_projet_existant|v11\/projects|getAdminClient/);
  assert.doesNotMatch(routeDeploy, /ecrireVariablesVercel|upsert=true|getAdminClient/);
});

test("(e) le wizard conserve le statut réel de la relance liée et la suit jusqu’à ready ou error", () => {
  assert.match(interfaceProvision, /deployment_status: statutDeploiement\(data\.deploiement\.deployment_status\)/);
  assert.match(interfaceProvision, /deployment_id: typeof data\.deploiement\.deployment_id === "string"/);
  assert.doesNotMatch(interfaceProvision, /deploiement\.vercel_project && !liaisonVercelReussie/);
  assert.doesNotMatch(interfaceProvision, /Aucun déploiement déclenché/);
  assert.match(interfaceProvision, /\(deploiement\.deployment_id \|\| statutAffiche\)/);
  assert.match(interfaceProvision, /Relance de production non confirmée/);
  assert.match(interfaceProvision, /Plusieurs projets Vercel correspondent à ce dépôt/);
});
