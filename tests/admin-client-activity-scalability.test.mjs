import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";

const route = readFileSync(
  new URL("../app/api/admin/activite-clients/route.ts", import.meta.url),
  "utf8",
);
const composant = readFileSync(
  new URL("../components/admin-activite-clients.tsx", import.meta.url),
  "utf8",
);
const migration = readFileSync(
  new URL("../supabase/migrations/202611040001_borner_stats_activite_clients.sql", import.meta.url),
  "utf8",
);

test("les boutiques de l'activité client sont recherchées et paginées côté serveur", () => {
  assert.match(route, /boutiques_q: z\.string\(\)\.trim\(\)\.max\(120/);
  assert.match(route, /boutiques_page: z\.coerce\.number\(\)\.int\(\)\.min\(1\)/);
  assert.match(route, /\.or\(`name\.ilike\.\$\{motif\},slug\.ilike\.\$\{motif\}`\)/);
  assert.match(route, /\.range\(debut, debut \+ TAILLE_BOUTIQUES - 1\)/);
  assert.match(route, /boutiques_pagination:/);
  assert.doesNotMatch(route, /from\("tenants"\)\.select\("id,slug,name"\)\.order\("name"\)/);
  assert.doesNotMatch(route, /statistiques\.data\.boutiques/);
  assert.match(migration, /and \(p_tenant_id is null or activite\.tenant_id = p_tenant_id\)/);
  assert.doesNotMatch(migration, /jsonb_agg/);
  assert.match(migration, /'boutiques_actives'/);
});

test("l'activité client n'affiche plus un menu déroulant non borné de boutiques", () => {
  assert.match(composant, /Rechercher une boutique par nom ou identifiant/);
  assert.match(composant, /boutiques_q:\s*rechercheBoutique/);
  assert.match(composant, /boutiques_page:\s*String\(pageBoutiques\)/);
  assert.match(composant, /boutiquesPagination\.pages/);
  assert.match(composant, /libelle="boutiques"/);
  assert.match(composant, /Toutes les boutiques/);
  assert.doesNotMatch(composant, /<select[\s\S]{0,250}resultat\?\.boutiques\.map/);
});

test("la clé de réponse de l’activité inclut les mêmes filtres que la clé affichée", () => {
  const cleAffichee = composant.match(/const cleRequete = `([^`]+)`/)?.[1];
  const cleChargee = composant.match(/const cle = `([^`]+)`/)?.[1];

  assert.ok(cleAffichee);
  assert.equal(cleChargee, cleAffichee);
  assert.match(cleChargee, /\$\{rechercheBoutique\}\|\$\{pageBoutiques\}/);
});
