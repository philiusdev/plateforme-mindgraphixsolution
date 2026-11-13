import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";

const route = readFileSync(
  new URL("../app/api/admin/sites/integrations/route.ts", import.meta.url),
  "utf8",
);
const panel = readFileSync(
  new URL("../components/admin/panneau-developpement.tsx", import.meta.url),
  "utf8",
);
const styles = readFileSync(
  new URL("../components/admin/panneau-developpement.module.css", import.meta.url),
  "utf8",
);

test("les integrations exposent le projet Supabase partage et les compteurs du site", () => {
  assert.match(route, /const supabase = \{/);
  assert.match(route, /shared: true/);
  assert.match(route, /from\("tickets"\)\.select\("id", \{ count: "exact", head: true \}\)\.eq\("site_id", site\.id\)/);
  assert.match(route, /from\("agency_requests"\)\.select\("id", \{ count: "exact", head: true \}\)\.eq\("site_id", site\.id\)/);
  assert.match(route, /from\("leads"\)\.select\("id", \{ count: "exact", head: true \}\)\.eq\("site_id", site\.id\)/);
  assert.match(route, /from\("site_credentials"\).*\.is\("revoked_at", null\)/s);
  assert.match(route, /supabase\.counts = \{/);
  assert.match(route, /supabase,\n\s+limitations:/);
});

test("un site sans GitHub ni Vercel garde ses compteurs Supabase lisibles", () => {
  assert.match(route, /indisponibles\.length === 2 && !supabase\.configured \? 503 : 200/);
  assert.doesNotMatch(
    panel,
    /if \(!site\.deploiement\?\.github_repository && !site\.deploiement\?\.vercel_project_id\)/,
  );
});

test("le panneau developpement affiche un tableau Supabase par site", () => {
  assert.match(panel, /id="donnees-supabase"/);
  assert.match(panel, /Projet partagé par tous les sites/);
  assert.match(panel, /supabase\.counts/);
  assert.match(panel, /supabase\.project\?\.ref/);
  assert.match(panel, /supabase\?\.latency_ms/);
  assert.match(panel, /<th scope="col">Tickets<\/th>/);
  assert.match(panel, /<th scope="col">Demandes<\/th>/);
  assert.match(panel, /<th scope="col">Clés API<\/th>/);
});

test("le panneau resume les integrations dans des cartes et reste responsive", () => {
  assert.match(panel, /<GrilleKpi auto=\{vue !== "tout"\}>/);
  assert.match(panel, /<KpiConsole/);
  assert.match(panel, /Dépôts GitHub/);
  assert.match(panel, /Déploiements Vercel/);
  assert.match(panel, /Données Supabase/);
  assert.match(styles, /grid-template-columns: repeat\(auto-fit, minmax\(110px, 1fr\)\)/);
  assert.match(styles, /@media \(max-width: 700px\)/);
});

test("les KPI de développement ne transforment pas le chargement ou une panne fournisseur en zéro", () => {
  assert.match(panel, /const donneesCourantes = cleDernieresDonnees === cleRequete/);
  assert.match(
    panel,
    /valeur=\{nombre\(donneesCourantes && erreursVercel\.length === 0 \? resume\.deployments\.length : null\)\}/,
  );
  assert.match(panel, /resume\.supabase\.tickets \+ resume\.supabase\.demandes\s*: null/);
  assert.match(panel, /états GitHub indisponibles/);
});
