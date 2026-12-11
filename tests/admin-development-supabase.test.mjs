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
  // Le bloc `supabase` (projet partage, compteurs tickets/demandes/prospects/
  // cles actives) n'est plus calcule par la console : il doit venir de
  // mgs-vps, qui sert la meme forme. En attendant, aucun compteur n'est
  // invente ici et la route relaie la reponse de l'API.
  assert.match(route, /proxyAdmin\(request, \{[\s\S]{0,120}chemin: "\/v1\/admin\/sites\/integrations"/);
  assert.match(route, /requirePlatformPermission\(request, "development\.view"\)/);
  assert.doesNotMatch(route, /getAdminClient|@supabase\/|supabase-admin|from\("tickets"\)|from\("site_credentials"\)/);
});

test("un site sans GitHub ni Vercel garde ses compteurs Supabase lisibles", () => {
  // Le statut 503 historique (GitHub et Vercel absents, Supabase non
  // configure) est decide par mgs-vps ; la console relaie le statut.
  assert.match(route, /proxyAdmin/);
  assert.doesNotMatch(route, /indisponibles\.length === 2/);
  assert.doesNotMatch(
    panel,
    /if \(!site\.deploiement\?\.github_repository && !site\.deploiement\?\.vercel_project_id\)/,
  );
});

test("le panneau developpement affiche un tableau de donnees MGS par site", () => {
  assert.match(panel, /id="donnees-mgs"/);
  assert.match(panel, /Base MGS partagée par tous les sites/);
  assert.match(panel, /integration\?\.supabase|integration\.supabase\.counts/);
  assert.match(panel, /mgs\?\.project\?\.ref/);
  assert.match(panel, /mgs\?\.latency_ms/);
  assert.match(panel, /<th scope="col">Tickets<\/th>/);
  assert.match(panel, /<th scope="col">Demandes<\/th>/);
  assert.match(panel, /<th scope="col">Clés API<\/th>/);
});

test("le panneau resume les integrations dans des cartes et reste responsive", () => {
  assert.match(panel, /<GrilleKpi auto=\{vue !== "tout"\}>/);
  assert.match(panel, /<KpiConsole/);
  assert.match(panel, /Dépôts GitHub/);
  assert.match(panel, /Déploiements Vercel/);
  assert.match(panel, /Données MGS \(page\)/);
  assert.match(styles, /grid-template-columns: repeat\(auto-fit, minmax\(110px, 1fr\)\)/);
  assert.match(styles, /@media \(max-width: 700px\)/);
});

test("les KPI de développement ne transforment pas le chargement ou une panne fournisseur en zéro", () => {
  assert.match(panel, /const donneesCourantes = cleDernieresDonnees === cleRequete/);
  assert.match(
    panel,
    /valeur=\{nombre\(donneesCourantes && erreursVercel\.length === 0 \? resume\.deployments\.length : null\)\}/,
  );
  assert.match(panel, /resume\.mgs\.tickets \+ resume\.mgs\.demandes\s*: null/);
  assert.match(panel, /états GitHub indisponibles/);
});
