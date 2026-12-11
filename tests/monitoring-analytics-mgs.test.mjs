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

test("metrics, alerts, analytics, export et le PATCH d'acquittement sont relayes a mgs par cle de site", () => {
  const relais = [
    ["../app/api/v1/monitoring/metrics/route.ts", "/v1/monitoring/metrics"],
    ["../app/api/v1/monitoring/alerts/route.ts", "/v1/monitoring/alerts"],
    ["../app/api/v1/analytics/route.ts", "/v1/analytics"],
    ["../app/api/v1/analytics/export/route.ts", "/v1/analytics/export"],
  ];
  for (const [chemin, cible] of relais) {
    const source = lire(chemin);
    assert.match(source, /proxySite\(request, /, chemin);
    assert.match(source, new RegExp(cible.replaceAll("/", "\\/")), chemin);
    assert.doesNotMatch(source, /corpsEndpointAbsent|@supabase|getAdminClient|authenticateSite|supabase-admin/, chemin);
  }

  // L'acquittement est relayé en PATCH vers mgs : le type d'alerte (`id`)
  // est borné côté console (non vide, longueur limitée) puis encodé dans le
  // chemin `/v1/monitoring/alerts/:type` lu dans le montage mgs (`/v1`).
  // Contrat lu dans `monitoring-analytics.ts` de mgs (PATCH
  // `/monitoring/alerts/:id` sous le montage `/v1`, corps vide accepté,
  // réponse `{ ok, type, acquitte_le }`). Dégradé explicite si un backend
  // déployé ne porte pas encore la route : le relais ne fabrique rien, son
  // 404 repart tel quel via `proxySite`.
  const alerteId = lire("../app/api/v1/monitoring/alerts/[id]/route.ts");
  assert.match(alerteId, /export async function PATCH\(/);
  assert.match(alerteId, /proxySite\(request, `\/v1\/monitoring\/alerts\/\$\{encodeURIComponent\(id\)\}`\)/);
  assert.match(alerteId, /LONGUEUR_MAX_TYPE_ALERTE/);
  assert.match(alerteId, /!id\.trim\(\)/);
  assert.match(alerteId, /status: 400/);
  assert.doesNotMatch(alerteId, /corpsEndpointAbsent|STATUT_ENDPOINT_ABSENT|ALERTES_MGS_ABSENTES/);
  assert.doesNotMatch(alerteId, /@supabase|getAdminClient|authenticateSite|supabase-admin/);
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
