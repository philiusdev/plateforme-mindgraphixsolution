import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";

import {
  AGE_AVERTISSEMENT_CLE_API_JOURS,
  AGE_CONSEILLEE_ROTATION_CLE_API_JOURS,
  evaluerAncienneteCleApi,
  evaluerCleApiUtilisable,
  evaluerInactiviteCleApi,
  genererCleApi,
  hacherCleApi,
  listerClesApi,
  listerClesSite,
  marquerCleApiUtilisee,
  prefixeCleApi,
  revoquerCleApi,
  rotaterCleApi,
  lireGraceRotationCleApiHeures,
  statutCleApi,
  verifierCleApi,
} from "../lib/api-keys.ts";

const migrationSql = readFileSync(
  new URL("../supabase/migrations/202611160003_api_keys.sql", import.meta.url),
  "utf8",
);
const migrationSuiviUsageSql = readFileSync(
  new URL("../supabase/migrations/202611160004_api_keys_last_used_et_rotation.sql", import.meta.url),
  "utf8",
);

const SITE_ID = "22222222-2222-4222-8222-222222222222";
const TENANT_ID = "11111111-1111-4111-8111-111111111111";

/**
 * Client piege : toute lecture ou ecriture leve. Les fonctions retirees
 * doivent refuser sans jamais le toucher.
 */
function creerClientPiege() {
  const piege = () => { throw new Error("acces base interdit dans ce test"); };
  return {
    from: piege,
    rpc: piege,
  };
}

test("genererCleApi produit un jeton mgs_api_ unique et bien forme", () => {
  const a = genererCleApi();
  const b = genererCleApi();
  assert.match(a, /^mgs_api_[A-Za-z0-9_-]{43}$/);
  assert.equal(a.length, 51);
  assert.notEqual(a, b);
});

test("hacherCleApi suit SHA-256 hexadecimal", () => {
  assert.equal(
    hacherCleApi("abc"),
    "ba7816bf8f01cfea414140de5dae2223b00361a396177a9cb410ff61f20015ad",
  );
  assert.match(hacherCleApi(genererCleApi()), /^[a-f0-9]{64}$/);
});

test("verifierCleApi repond vrai pour la bonne cle et faux sinon", () => {
  const cle = genererCleApi();
  const hash = hacherCleApi(cle);

  // Vrai : la cle presentee correspond a l'empreinte stockee.
  assert.equal(verifierCleApi(cle, hash), true);

  // Faux : une autre cle, une empreinte trafiquee, une forme invalide.
  assert.equal(verifierCleApi(genererCleApi(), hash), false);
  assert.equal(verifierCleApi(cle, hacherCleApi(genererCleApi())), false);
  assert.equal(verifierCleApi(cle, hash.replace(/^../, "00")), false);
  assert.equal(verifierCleApi(cle, "pas-un-hex"), false);
  assert.equal(verifierCleApi(cle, "abc"), false);
  assert.equal(verifierCleApi("", hash), false);
  assert.equal(verifierCleApi("x".repeat(1024), hash), false);
});

test("prefixeCleApi ne devoile pas le secret complet", () => {
  const cle = genererCleApi();
  const prefixe = prefixeCleApi(cle);
  assert.equal(prefixe.length, 16);
  assert.equal(prefixe, cle.slice(0, 16));
  assert.equal(cle.length - prefixe.length, 35);
  assert.equal(prefixe.startsWith("mgs_api_"), true);
});

test("la rotation est retiree : refus explicite sans toucher a la base", async () => {
  const resultat = await rotaterCleApi(creerClientPiege(), {
    siteId: SITE_ID,
    tenantId: TENANT_ID,
    label: "Intégration ERP",
  });
  assert.deepEqual(resultat, { ok: false, raison: "rotation_refusee" });
});

test("la grace de rotation reste lisible et bornee (constante pure)", () => {
  // Lecture d'environnement : illisible => defaut, jamais une grace infinie.
  assert.equal(lireGraceRotationCleApiHeures(undefined), 24);
  assert.equal(lireGraceRotationCleApiHeures(""), 24);
  assert.equal(lireGraceRotationCleApiHeures("pas-un-nombre"), 24);
  assert.equal(lireGraceRotationCleApiHeures("-5"), 24);
  assert.equal(lireGraceRotationCleApiHeures("48"), 48);
  assert.equal(lireGraceRotationCleApiHeures("999999"), 24 * 30);
});

test("la revocation est retiree : refus explicite sans toucher a la base", async () => {
  const resultat = await revoquerCleApi(creerClientPiege(), "99999999-9999-4999-8999-999999999999");
  assert.deepEqual(resultat, { ok: false, raison: "revocation_echouee" });
});

test("les listes sont retirees : erreur explicite, jamais une fausse liste", async () => {
  const piege = creerClientPiege();
  assert.deepEqual(await listerClesApi(piege), { cles: [], error: "liste_indisponible" });
  assert.deepEqual(
    await listerClesSite(piege, SITE_ID),
    { cles: [], error: "liste_indisponible" },
  );
});

test("la note d'usage est retiree : ok false sans toucher a la base", async () => {
  const resultat = await marquerCleApiUtilisee(creerClientPiege(), "clef-1");
  assert.deepEqual(resultat, { ok: false });
});

test("evaluerCleApiUtilisable suit les etats de la cle", () => {
  const maintenant = Date.parse("2026-11-16T12:00:00.000Z");

  // Active : utilisable, hors grace.
  assert.deepEqual(
    evaluerCleApiUtilisable({ active: true, revoked_at: null }, maintenant),
    { utilisable: true, enGrace: false },
  );

  // Revoquee : refusee meme en grace residuelle.
  assert.deepEqual(
    evaluerCleApiUtilisable(
      { active: false, revoked_at: "2026-11-15T00:00:00.000Z", replaced_at: "2026-11-14T00:00:00.000Z", grace_until: "2026-11-17T00:00:00.000Z" },
      maintenant,
    ),
    { utilisable: false, raison: "cle_revoquee" },
  );

  // Remplacee en grace : utilisable, en grace.
  assert.deepEqual(
    evaluerCleApiUtilisable(
      { active: false, revoked_at: null, replaced_at: "2026-11-16T00:00:00.000Z", grace_until: "2026-11-17T00:00:00.000Z" },
      maintenant,
    ),
    { utilisable: true, enGrace: true },
  );

  // Remplacee, grace ecoulee : refusee.
  assert.deepEqual(
    evaluerCleApiUtilisable(
      { active: false, revoked_at: null, replaced_at: "2026-11-14T00:00:00.000Z", grace_until: "2026-11-15T00:00:00.000Z" },
      maintenant,
    ),
    { utilisable: false, raison: "grace_expiree" },
  );

  // Remplacee, grace illisible : refusee (le doute refuse).
  assert.deepEqual(
    evaluerCleApiUtilisable(
      { active: false, revoked_at: null, replaced_at: "2026-11-14T00:00:00.000Z", grace_until: "pas-une-date" },
      maintenant,
    ),
    { utilisable: false, raison: "grace_expiree" },
  );

  // Inactive sans marqueur : refusee.
  assert.deepEqual(
    evaluerCleApiUtilisable({ active: false, revoked_at: null }, maintenant),
    { utilisable: false, raison: "cle_inactive" },
  );
});

test("statutCleApi derive l'etat reel sans ambiguite", () => {
  assert.equal(statutCleApi({ active: true, revoked_at: null, replaced_at: null }), "active");
  assert.equal(statutCleApi({ active: false, revoked_at: null, replaced_at: "2026-11-16T00:00:00.000Z" }), "remplacee");
  assert.equal(statutCleApi({ active: false, revoked_at: "2026-11-16T00:00:00.000Z", replaced_at: "2026-11-15T00:00:00.000Z" }), "revoquee");
  // Ligne inactive sans marqueur : lue revoquee, jamais acceptee.
  assert.equal(statutCleApi({ active: false, revoked_at: null, replaced_at: null }), "revoquee");
});

test("evaluerInactiviteCleApi signale 30 jours sans usage sans fausse alerte", () => {
  const maintenant = Date.parse("2026-11-16T00:00:00.000Z");

  // Jamais servie, creee il y a 45 jours : alerte.
  const jamais = evaluerInactiviteCleApi(null, "2026-10-02T00:00:00.000Z", maintenant);
  assert.equal(jamais.inactive, true);
  assert.equal(jamais.joursSansUsage, 45);

  // Servie il y a 10 jours : pas d'alerte.
  const recente = evaluerInactiviteCleApi("2026-11-06T00:00:00.000Z", "2026-01-01T00:00:00.000Z", maintenant);
  assert.equal(recente.inactive, false);
  assert.equal(recente.joursSansUsage, 10);

  // Servie il y a 30 jours : alerte (seuil atteint).
  const seuil = evaluerInactiviteCleApi("2026-10-17T00:00:00.000Z", "2026-01-01T00:00:00.000Z", maintenant);
  assert.equal(seuil.inactive, true);
  assert.equal(seuil.joursSansUsage, 30);

  // Dates illisibles : pas de fausse alerte.
  assert.deepEqual(evaluerInactiviteCleApi(null, null, maintenant), { inactive: false, joursSansUsage: null });
  assert.deepEqual(evaluerInactiviteCleApi("pas-une-date", "pas-une-date", maintenant), { inactive: false, joursSansUsage: null });
});

test("evaluerAncienneteCleApi signale une cle trop ancienne sans fausse alerte", () => {
  const maintenant = Date.parse("2026-11-16T00:00:00.000Z");

  assert.equal(AGE_AVERTISSEMENT_CLE_API_JOURS, 60);
  assert.equal(AGE_CONSEILLEE_ROTATION_CLE_API_JOURS, 90);

  // Recente : moins de 60 jours.
  const recente = evaluerAncienneteCleApi("2026-11-10T00:00:00.000Z", maintenant);
  assert.equal(recente.statut, "recente");
  assert.equal(recente.joursDepuisCreation, 6);

  // Avertissement : 60 jours ou plus, moins de 90.
  const avertissement = evaluerAncienneteCleApi("2026-09-10T00:00:00.000Z", maintenant);
  assert.equal(avertissement.statut, "avertissement");
  assert.equal(avertissement.joursDepuisCreation, 67);

  // Trop ancienne : 90 jours ou plus.
  const ancienne = evaluerAncienneteCleApi("2026-08-01T00:00:00.000Z", maintenant);
  assert.equal(ancienne.statut, "ancienne");
  assert.equal(ancienne.joursDepuisCreation, 107);

  // Inconnue : une date illisible ne produit jamais de fausse alerte.
  assert.deepEqual(evaluerAncienneteCleApi(null, maintenant), { statut: "inconnue", joursDepuisCreation: null });
  assert.deepEqual(evaluerAncienneteCleApi("pas-une-date", maintenant), { statut: "inconnue", joursDepuisCreation: null });

  // Futur ou jour J : jamais negatif.
  assert.deepEqual(
    evaluerAncienneteCleApi("2027-01-01T00:00:00.000Z", maintenant),
    { statut: "recente", joursDepuisCreation: 0 },
  );
});

test("la migration 202611160003 pose les invariants attendus", () => {
  assert.match(migrationSql, /create table if not exists public\.api_keys/);
  assert.match(migrationSql, /site_id uuid not null references public\.sites\(id\) on delete cascade/);
  assert.match(migrationSql, /tenant_id uuid not null references public\.tenants\(id\) on delete cascade/);
  assert.match(migrationSql, /alter table public\.api_keys enable row level security/);
  assert.match(migrationSql, /revoke all on public\.api_keys from anon, authenticated/);
  assert.match(migrationSql, /grant select, insert, update, delete on public\.api_keys to service_role/);
  assert.match(migrationSql, /create unique index if not exists api_keys_une_active_par_site/);
  assert.match(migrationSql, /where active;/);
  assert.match(migrationSql, /create or replace function public\.rotater_cle_api_site/);
  assert.match(migrationSql, /security definer/);
  assert.match(migrationSql, /revoke all on function public\.rotater_cle_api_site\(uuid, uuid, text, text, text\)/);
});

test("la migration 202611160004 est additive, idempotente et notre usage du compteur", () => {
  assert.match(
    migrationSuiviUsageSql,
    /alter table public\.api_keys\s+add column if not exists last_usage_request_count integer not null default 0/,
  );
  assert.match(migrationSuiviUsageSql, /create or replace function public\.incrementer_compteur_cle_api\(/);
  assert.match(migrationSuiviUsageSql, /security definer/);
  assert.match(migrationSuiviUsageSql, /set search_path = ''/);
  assert.match(migrationSuiviUsageSql, /revoke all on function public\.incrementer_compteur_cle_api\(uuid\)/);
  assert.match(migrationSuiviUsageSql, /grant execute on function public\.incrementer_compteur_cle_api\(uuid\)\s+to service_role/);
  assert.match(migrationSuiviUsageSql, /where id = p_key_id\s+and active/i);
  // Additif : rien n'est supprime, rien n'est modifie.
  assert.doesNotMatch(migrationSuiviUsageSql, /drop\s+table|drop\s+column|alter\s+table\s+public\.api_keys\s+(alter|rename|drop)/i);
});

test("les routes v1 des cles ne parlent plus a aucune base", () => {
  for (const chemin of [
    "../app/api/v1/api-keys/route.ts",
    "../app/api/v1/api-keys/[id]/route.ts",
    "../app/api/v1/sites/keys/route.ts",
    "../app/api/v1/sites/keys/[id]/route.ts",
    "../app/api/v1/sites/keys/rotate/route.ts",
  ]) {
    const source = readFileSync(new URL(chemin, import.meta.url), "utf8");
    assert.doesNotMatch(source, /@supabase|getAdminClient|auth\.supabase/, chemin);
    assert.match(source, /ARRET_CLES_API_V1/, chemin);
  }
  const payload = readFileSync(new URL("../lib/arrets-console-payload.ts", import.meta.url), "utf8");
  assert.match(payload, /CLES_API_V1_RETIRES/);
});
