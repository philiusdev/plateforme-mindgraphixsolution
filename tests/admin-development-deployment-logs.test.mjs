import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";

const routeLogs = readFileSync(
  new URL("../app/api/admin/development/providers/deployments/[deploymentId]/logs/route.ts", import.meta.url),
  "utf8",
);
const inventaire = readFileSync(
  new URL("../components/admin/inventaire-fournisseurs.tsx", import.meta.url),
  "utf8",
);
const panneauDeveloppement = readFileSync(
  new URL("../components/admin/panneau-developpement.tsx", import.meta.url),
  "utf8",
);
const dashboard = readFileSync(new URL("../components/admin-dashboard.tsx", import.meta.url), "utf8");

test("les journaux d'un déploiement global sont authentifiés puis relayés au VPS", () => {
  assert.match(routeLogs, /requirePlatformPermission\(request, "development\.view"\)/);
  assert.match(routeLogs, /roleAutorisePermission\(authorization\.role, "vercel\.view"\)/);
  assert.match(routeLogs, /proxyAdmin\(request, \{[\s\S]{0,200}deployments\//);
  assert.match(routeLogs, /encodeURIComponent\(deploymentId\)/);
  // La liaison au projet verifie, le masquage et la borne de taille sont
  // appliques par mgs-vps (tests dedies).
});

test("l'historique de déploiement affiche les logs dans le centre, sans lien d'aperçu externe", () => {
  assert.match(inventaire, /\/api\/admin\/development\/providers\/deployments\/\$\{encodeURIComponent\(deploiement\.id\)\}\/logs/);
  assert.match(inventaire, /Voir les logs/);
  assert.doesNotMatch(inventaire, /href=\{deploiement\.url\}/);
  assert.doesNotMatch(inventaire, /href=\{deploiement\.inspector_url\}/);
});

test("une erreur des journaux propose une nouvelle lecture depuis le tiroir", () => {
  assert.match(panneauDeveloppement, /Réessayer les journaux/);
  assert.match(panneauDeveloppement, /setRevision\(\(value\) => value \+ 1\)/);
  assert.match(panneauDeveloppement, /disabled=\{loading\}/);
});

test("la suspension réversible depuis Développement réutilise la route sécurisée des sites", () => {
  assert.match(panneauDeveloppement, /canManageSites &&/);
  assert.match(panneauDeveloppement, /Archiver le site/);
  assert.match(panneauDeveloppement, /Réactiver le site/);
  assert.match(panneauDeveloppement, /onChangerArchive\(row\.site, suspendre \? "archiver" : "restaurer"\)/);
  assert.match(dashboard, /onChangerArchive=\{changerArchiveSite\}/);
  assert.match(dashboard, /confirmer=\{demander\}/);
});
