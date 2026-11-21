import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import test from "node:test";

const lire = (chemin) => readFile(new URL(chemin, import.meta.url), "utf8");

test("sites : états Vercel sans événement sont sondés et synchronisés activement", async () => {
  const tableau = await lire("../components/admin/tableau-sites.tsx");
  const dash = await lire("../components/admin-dashboard.tsx");

  // La tableau synchronise les « État non reçu » : site à projet Vercel sans état.
  assert.match(tableau, /deploiement\.vercel_project_id[\s\S]{0,300}deploiement\.statut === null/);
  assert.match(tableau, /fetch\(`\/api\/admin\/sites\/\$\{site\.id\}\/status`/);
  assert.match(tableau, /sitesSondes/);
  assert.match(tableau, /onSynchronisqueSites/);

  // Dashboard branch : reload depuis le hook lire.
  assert.match(dash, /onSynchronisqueSites=\{\(\) => void lire\(\["sites"\]\)\}/);
});

test("sites : le ping rend le site synchronisé et le retire du set une fois lu", async () => {
  const tableau = await lire("../components/admin/tableau-sites.tsx");
  assert.match(tableau, /if \(!actif\) return;/);
  assert.match(tableau, /resultat\.status === "fulfilled" && resultat\.value\.synchronise/);
  assert.match(tableau, /sitesSondes\.current\.has\(site\.id\)/);
});

test("sites : le ping retourne le statut de la route avec tolerance aux erreurs", async () => {
  const tableau = await lire("../components/admin/tableau-sites.tsx");
  assert.match(tableau, /response\.json\(\)\.catch\(\(\) => null\)/);
  assert.match(tableau, /corps as \{ deployment_status\?: unknown \} \| null\)\?\.deployment_status/);
  assert.match(tableau, /slice\(0, 10\)/);
});
