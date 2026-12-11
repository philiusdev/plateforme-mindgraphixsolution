import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";

const routeHealth = readFileSync(new URL("../app/api/health/route.ts", import.meta.url), "utf8");
const disponibilite = readFileSync(new URL("../lib/site-availability.ts", import.meta.url), "utf8");

test("une lenteur isolée ne suffit pas à déclarer un site injoignable", () => {
  assert.match(disponibilite, /const DELAI_TENTATIVE_PROBE_MS = 4000/);
  assert.match(disponibilite, /const DELAI_CONFIRMATION_PROBE_MS = 250/);

  const premierGet = disponibilite.indexOf('await demander("GET")');
  const getDeConfirmation = disponibilite.indexOf('await demander("GET")', premierGet + 1);
  assert.notEqual(premierGet, -1);
  assert.notEqual(getDeConfirmation, -1);
  assert.ok(
    getDeConfirmation > premierGet,
    "un GET de confirmation doit précéder le verdict « injoignable »",
  );
});

test("les sites archives sont exclus des sondes et du comptage de santé", () => {
  // La liste vient de mgs (`sites_archive=actifs`), et la sonde re-filtre
  // `archived_at` cote console avant de sonder : un site archive ne doit
  // ni etre sonde en HTTP ni degrader la sante.
  assert.match(routeHealth, /sites_archive=actifs/);
  assert.match(routeHealth, /chaineOuNull\(ligne\.archived_at\)/);
});

test("la sonde de sante lit mgs et sonde en HTTP direct, sans ecrire en base", () => {
  assert.match(routeHealth, /sonderMgs\(\)/);
  assert.match(routeHealth, /lireMgsJson<unknown>\("\/v1\/admin"/);
  assert.match(routeHealth, /sections=sites/);
  assert.match(routeHealth, /await sonderSites\(/);
  assert.match(routeHealth, /tests_perimes: null/);
  assert.doesNotMatch(routeHealth, /@supabase|getAdminClient|enregistrerProbes|DERNIERE_MIGRATION_ATTENDUE/);
  assert.doesNotMatch(disponibilite, /@supabase|getAdminClient|supabase-admin/);
  assert.match(disponibilite, /cacheProbes = new Map/);
  assert.match(disponibilite, /export async function sonderSites/);
});
