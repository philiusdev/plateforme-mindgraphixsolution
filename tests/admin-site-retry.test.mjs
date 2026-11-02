import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";

const routeDeploy = readFileSync(new URL("../app/api/admin/sites/deploy/route.ts", import.meta.url), "utf8");
const panneauSites = readFileSync(new URL("../components/admin/tableau-sites.tsx", import.meta.url), "utf8");
const tableauAdmin = readFileSync(new URL("../components/admin-dashboard.tsx", import.meta.url), "utf8");

test("la reprise reste sur la route reservee et permet de terminer une association partielle", () => {
  assert.match(routeDeploy, /reprise: z\.literal\(true\)/);
  assert.match(routeDeploy, /site\.github_repository && site\.vercel_project_id/);
  assert.match(routeDeploy, /adresseCompatibleAvecProjet\(site\.url, site\.name\)/);
  assert.match(tableauAdmin, /site_id: site\.id, reprise: true/);
  assert.match(panneauSites, /roleAutorisePermission\(role, "sites\.provision"\)/);
  assert.match(panneauSites, /Créer le projet/);
  assert.doesNotMatch(routeDeploy, /typeSite\.data === "application"/);
});

test("la reprise renvoie queued et l'ecran attend la confirmation du webhook", () => {
  assert.match(routeDeploy, /deployment_status: "queued"/);
  assert.match(panneauSites, /en attente de confirmation du webhook Vercel/i);
  assert.match(panneauSites, /Vercel confirme que le déploiement est prêt/);
});

test("aucun echec de provisionnement ne supprime le depot ou le projet externes", () => {
  assert.doesNotMatch(routeDeploy, /method:\s*"DELETE"/);
  assert.match(routeDeploy, /ressources externes conservees/);
});
