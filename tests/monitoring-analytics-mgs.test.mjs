import assert from "node:assert/strict";
import { existsSync, readFileSync } from "node:fs";
import test from "node:test";

import {
  STATUT_ENDPOINT_ABSENT,
  corpsEndpointAbsent,
} from "../lib/mgs-api/endpoint-absent.ts";

const lire = (chemin) => readFileSync(new URL(chemin, import.meta.url), "utf8");

test("un endpoint sans equivalent mgs repond 501 avec code et raison, sans donnee inventee", () => {
  assert.equal(STATUT_ENDPOINT_ABSENT, 501);
  const corps = corpsEndpointAbsent({
    code: "EXEMPLE_ABSENT",
    raison: "Aucun endpoint mgs équivalent.",
  });
  assert.equal(corps.code, "EXEMPLE_ABSENT");
  assert.equal(corps.detail, "Aucun endpoint mgs équivalent.");
  assert.match(corps.error, /indisponible/i);
  assert.equal("remplacement" in corps, false);
  assert.deepEqual(Object.keys(corps).sort(), ["code", "detail", "error"]);
});

test("monitoring/health se lit depuis mgs sans Supabase", () => {
  const route = lire("../app/api/v1/monitoring/health/route.ts");
  const verification = lire("../lib/monitoring/health-check.ts");
  assert.match(route, /verifierSanteGlobale\(\)/);
  assert.doesNotMatch(route, /getAdminClient|@supabase|supabase-admin/);
  // Les commentaires citent l'ancienne lecture ; aucun appel ne subsiste.
  assert.doesNotMatch(verification, /@supabase|getAdminClient|supabase-admin|from\("sites"\)|\.rpc\(/);
  assert.match(verification, /sonderMgs\(\)/);
  assert.match(verification, /api_mgs/);
  assert.match(verification, /base_mgs/);
});

test("metrics, alerts et analytics repondent 501 explicite sans Supabase ni auth de site", () => {
  const routes = [
    ["../app/api/v1/monitoring/metrics/route.ts", "METRIQUES_MGS_ABSENTES"],
    ["../app/api/v1/monitoring/alerts/route.ts", "ALERTES_MGS_ABSENTES"],
    ["../app/api/v1/monitoring/alerts/[id]/route.ts", "ALERTES_MGS_ABSENTES"],
    ["../app/api/v1/analytics/route.ts", "ANALYTICS_MGS_ABSENTS"],
    ["../app/api/v1/analytics/export/route.ts", "ANALYTICS_MGS_ABSENTS"],
  ];
  for (const [chemin, code] of routes) {
    const source = lire(chemin);
    assert.match(source, /corpsEndpointAbsent/, chemin);
    assert.match(source, new RegExp(code), chemin);
    assert.match(source, /STATUT_ENDPOINT_ABSENT/, chemin);
    assert.doesNotMatch(source, /@supabase|getAdminClient|authenticateSite|supabase-admin/, chemin);
  }
});

test("les collecteurs Supabase de monitoring et analytics ont disparu", () => {
  for (const chemin of [
    "../lib/monitoring/collector.ts",
    "../lib/monitoring/alerter.ts",
    "../lib/monitoring/health/health.ts",
    "../lib/analytics/tracker.ts",
    "../lib/analytics/reports.ts",
  ]) {
    assert.equal(existsSync(new URL(chemin, import.meta.url)), false, chemin);
  }
});

test("la sonde distingue mgs HS, base HS, site HS, inactif et fournisseur absent", () => {
  const sante = lire("../app/api/health/route.ts");
  assert.match(sante, /nom: "api mgs"/);
  assert.match(sante, /nom: "base de donnees"/);
  assert.match(sante, /la base de mgs ne repond pas/);
  assert.match(sante, /nom: "boutiques joignables"/);
  assert.match(sante, /siteEstActif\(ligne\.last_seen_at/);
  assert.match(sante, /nom: "facturation configuree"/);
  assert.match(sante, /aucun fournisseur de facturation configure chez mgs/);
  assert.match(sante, /"facturationConfiguree"|facturationConfiguree/);
  assert.match(sante, /billing_configured/);
  // Metrique sans source : indisponible explicite, jamais un zero.
  assert.match(sante, /lecture des sites indisponible \(session administrateur requise\)/);
  assert.match(sante, /tests_perimes: null/);
});

test("le composant sante affiche « Indisponible » pour une mesure sans source", () => {
  const composant = lire("../components/admin/sante-plateforme.tsx");
  assert.match(composant, /afficherMesure/);
  assert.match(composant, /"Indisponible"/);
  assert.match(composant, /tests_perimes: number \| null/);
});
