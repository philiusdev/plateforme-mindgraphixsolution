import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";

const {
  ARRET_WEBHOOKS_V1,
  ARRET_CLES_API_V1,
  ARRET_RECHERCHE_V1,
  ARRET_NOTIFICATION_EMAIL_V1,
  ARRET_NOTIFICATION_SMS_V1,
  ARRET_SAUVEGARDES_V1,
  ARRET_SNAPSHOT_RUNNER,
  ARRET_SITE_SUSPENDUS,
  ARRET_WEBHOOK_VERCEL_SANS_EQUIVALENT,
  ARRET_WEBHOOK_VERCEL_NON_CONFIGURE,
  ARRET_WORKFLOWS_V1,
  ARRET_SYNC_V1,
  construireCorpsArretConsole,
} = await import("../lib/arrets-console-payload.ts");

const ARRETS_410 = [
  [ARRET_WEBHOOKS_V1, "WEBHOOKS_V1_RETIRES"],
  [ARRET_CLES_API_V1, "CLES_API_V1_RETIRES"],
  [ARRET_RECHERCHE_V1, "RECHERCHE_V1_RETIREE"],
  [ARRET_NOTIFICATION_EMAIL_V1, "NOTIFICATIONS_EMAIL_RETIREE"],
  [ARRET_NOTIFICATION_SMS_V1, "NOTIFICATIONS_SMS_RETIREE"],
  [ARRET_SAUVEGARDES_V1, "SAUVEGARDES_V1_RETIREE"],
  [ARRET_WORKFLOWS_V1, "WORKFLOWS_V1_RETIRES"],
  [ARRET_SYNC_V1, "SYNCHRONISATION_V1_RETIREE"],
];

test("les fonctions sans consommateur ni equivalent mgs rendent un 410 explicite", () => {
  for (const [arret, code] of ARRETS_410) {
    assert.equal(arret.statut, 410, code);
    assert.equal(arret.code, code);
    assert.ok(arret.error.trim(), code);
    assert.ok(arret.detail.trim(), code);
    const corps = construireCorpsArretConsole(arret);
    assert.equal(corps.code, code);
    assert.equal(corps.error, arret.error);
    assert.equal(corps.detail, arret.detail);
  }
});

test("les fonctions a consommateur reel sans equivalent mgs rendent un 503 explicite", () => {
  for (const [arret, code] of [
    [ARRET_SNAPSHOT_RUNNER, "SNAPSHOT_RUNNER_INDISPONIBLE"],
    [ARRET_SITE_SUSPENDUS, "SURVEILLANCE_SITES_SUSPENDUS_INDISPONIBLE"],
    [ARRET_WEBHOOK_VERCEL_SANS_EQUIVALENT, "WEBHOOK_VERCEL_SANS_EQUIVALENT_MGS"],
    [ARRET_WEBHOOK_VERCEL_NON_CONFIGURE, "WEBHOOK_VERCEL_NON_CONFIGURE"],
  ]) {
    assert.equal(arret.statut, 503, code);
    assert.equal(arret.code, code);
    assert.ok(arret.detail.trim(), code);
  }
});

test("chaque 410 nomme un remplacement reel ou l'absence explicite d'equivalent", () => {
  assert.match(ARRET_CLES_API_V1.remplacement.identifiants_site, /sites\/credential/);
  assert.match(ARRET_RECHERCHE_V1.remplacement.recherche_console, /\/api\/admin\/recherche/);
  assert.match(ARRET_SAUVEGARDES_V1.remplacement.sauvegardes, /backup\.sh/);
  assert.match(ARRET_SAUVEGARDES_V1.remplacement.restauration, /restore\.sh/);
  assert.match(ARRET_SAUVEGARDES_V1.detail, /restauration depuis la console est refusée/);
  assert.match(ARRET_NOTIFICATION_SMS_V1.remplacement.aucun_equivalent, /aucun endpoint mgs/);
});

test("aucun corps d'arret ne contient de donnee sensible", () => {
  const tous = [
    ...ARRETS_410.map(([arret]) => arret),
    ARRET_SNAPSHOT_RUNNER,
    ARRET_SITE_SUSPENDUS,
    ARRET_WEBHOOK_VERCEL_SANS_EQUIVALENT,
    ARRET_WEBHOOK_VERCEL_NON_CONFIGURE,
  ];
  for (const arret of tous) {
    const texte = JSON.stringify(construireCorpsArretConsole(arret)).toLowerCase();
    for (const interdit of ["site_id", "tenant_id", "key_hash", "bearer", "authorization"]) {
      assert.equal(texte.includes(interdit), false, `${arret.code}: champ interdit expose: ${interdit}`);
    }
  }
});

test("le webhook Vercel refuse le secret absent avant toute lecture de base", () => {
  const route = readFileSync(
    new URL("../app/api/webhooks/vercel/route.ts", import.meta.url),
    "utf8",
  );
  assert.doesNotMatch(route, /supabase|getAdminClient/i);
  const secret = route.indexOf("MGS_VERCEL_WEBHOOK_SECRET");
  const lectureCorps = route.indexOf("lireCorpsBrut(request)");
  const garde = route.indexOf("ARRET_WEBHOOK_VERCEL_NON_CONFIGURE");
  assert.ok(secret !== -1 && garde !== -1 && lectureCorps !== -1);
  assert.ok(garde < lectureCorps, "le refus sans secret doit preceder la lecture du corps");
  assert.match(route, /Buffer\.byteLength\(secret\) < 32/);
});
