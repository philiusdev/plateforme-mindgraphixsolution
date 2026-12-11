import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";

const routeDeploy = readFileSync(new URL("../app/api/admin/sites/deploy/route.ts", import.meta.url), "utf8");
const panneauSites = readFileSync(new URL("../components/admin/tableau-sites.tsx", import.meta.url), "utf8");
const tableauAdmin = readFileSync(new URL("../components/admin-dashboard.tsx", import.meta.url), "utf8");

test("la reprise reste sur la route reservee et permet de terminer une association partielle", () => {
  // La reprise (`reprise: true`) termine l'association cote mgs-vps ;
  // la console relaie GET/POST apres `sites.view` / `sites.provision`.
  assert.match(routeDeploy, /const CHEMIN = "\/v1\/admin\/sites\/deploy"/);
  assert.match(routeDeploy, /requirePlatformPermission\(request, "sites\.provision"\)/);
  assert.match(routeDeploy, /proxyAdmin\(request, \{[\s\S]{0,160}chemin: CHEMIN/);
  assert.doesNotMatch(routeDeploy, /getAdminClient|@supabase\/|supabase-admin/);
  assert.doesNotMatch(routeDeploy, /typeSite\.data === "application"/);
  assert.match(tableauAdmin, /site_id: site\.id, reprise: true/);
  assert.match(panneauSites, /roleAutorisePermission\(role, "sites\.provision"\)/);
  assert.match(panneauSites, /Créer le projet/);
});

test("la reprise renvoie queued et l'ecran attend la confirmation du webhook", () => {
  // `deployment_status: "queued"` est pose par mgs-vps ; l'ecran attend
  // toujours la confirmation du webhook Vercel.
  assert.match(routeDeploy, /proxyAdmin/);
  assert.doesNotMatch(routeDeploy, /deployment_status: "queued"/);
  assert.match(panneauSites, /en attente de confirmation du webhook Vercel/i);
  assert.match(panneauSites, /Vercel confirme que le déploiement est prêt/);
});

test("aucun echec de provisionnement ne supprime le depot ou le projet externes", () => {
  assert.doesNotMatch(routeDeploy, /method:\s*"DELETE"/);
  assert.doesNotMatch(routeDeploy, /getAdminClient|\.delete\(/);
  assert.match(routeDeploy, /proxyAdmin/);
});
