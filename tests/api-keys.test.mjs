import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";

import {
  AGE_AVERTISSEMENT_CLE_API_JOURS,
  AGE_CONSEILLEE_ROTATION_CLE_API_JOURS,
  evaluerAncienneteCleApi,
  genererCleApi,
  hacherCleApi,
  listerClesApi,
  marquerCleApiUtilisee,
  prefixeCleApi,
  revoquerCleApi,
  rotaterCleApi,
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

/**
 * Client factice destine aux tests. Il recopie le comportement SQL de
 * `rotater_cle_api_site` (migration 202611160003) : revocation de l'ancienne
 * cle active, insertion de la nouvelle, refus si le site n'existe pas.
 */
function creerFauxClient({ siteExistant = true, nomSite = "Boutique Test" } = {}) {
  const etat = { lignes: [], seq: 0, rpcAppels: [] };

  const correspond = (ligne, filtres) =>
    filtres.every(([op, colonne, valeur]) => {
      if (op === "eq") return ligne[colonne] === valeur;
      if (op === "is") {
        return valeur === null ? ligne[colonne] == null : ligne[colonne] === valeur;
      }
      return true;
    });

  function from() {
    return {
      select() {
        const filtres = [];
        let ordre = null;
        const builder = {
          eq(colonne, valeur) {
            filtres.push(["eq", colonne, valeur]);
            return builder;
          },
          is(colonne, valeur) {
            filtres.push(["is", colonne, valeur]);
            return builder;
          },
          order(colonne, options = {}) {
            ordre = { colonne, ascendant: options.ascending !== false };
            return builder;
          },
          async maybeSingle() {
            const trouvee = etat.lignes.find((ligne) => correspond(ligne, filtres));
            return {
              data: trouvee ? { ...trouvee } : null,
              error: null,
            };
          },
          then(resolve, reject) {
            let vues = etat.lignes.filter((ligne) => correspond(ligne, filtres));
            if (ordre) {
              vues = [...vues].sort((a, b) => {
                const x = a[ordre.colonne] ?? "";
                const y = b[ordre.colonne] ?? "";
                const signe = x < y ? -1 : x > y ? 1 : 0;
                return signe * (ordre.ascendant ? 1 : -1);
              });
            }
            return Promise.resolve({
              data: vues.map((ligne) => ({ ...ligne })),
              error: null,
            }).then(resolve, reject);
          },
        };
        return builder;
      },
      update(patch) {
        const filtres = [];
        const appliquees = () => {
          const modifiees = [];
          for (const ligne of etat.lignes) {
            if (!correspond(ligne, filtres)) continue;
            Object.assign(ligne, patch);
            modifiees.push(ligne);
          }
          return modifiees;
        };
        const builder = {
          eq(colonne, valeur) {
            filtres.push(["eq", colonne, valeur]);
            return builder;
          },
          is(colonne, valeur) {
            filtres.push(["is", colonne, valeur]);
            return builder;
          },
          select() {
            return Promise.resolve({
              data: appliquees().map((ligne) => ({ id: ligne.id })),
              error: null,
            });
          },
          then(resolve, reject) {
            return Promise.resolve({ data: appliquees(), error: null }).then(resolve, reject);
          },
        };
        return builder;
      },
    };
  }

  function rpc(nom, args) {
    etat.rpcAppels.push([nom, args]);
    if (nom === "rotater_cle_api_site") {
      return Promise.resolve(imiterRotation(etat, args, { siteExistant, nomSite }));
    }
    if (nom === "incrementer_compteur_cle_api") {
      // Recopie le comportement SQL de incrementer_compteur_cle_api : un
      // seul UPDATE atomique, limite aux cles actives.
      const pKeyId = args?.p_key_id;
      if (pKeyId) {
        for (const ligne of etat.lignes) {
          if (ligne.id === pKeyId && ligne.active) {
            ligne.last_usage_request_count = (ligne.last_usage_request_count ?? 0) + 1;
          }
        }
      }
      return Promise.resolve({ data: null, error: null });
    }
    return Promise.resolve({ data: null, error: { message: `rpc non simule : ${nom}` } });
  }

  return { client: { from, rpc }, etat };
}

function imiterRotation(etat, args, { siteExistant, nomSite }) {
  if (!args?.p_site_id || !args?.p_tenant_id) {
    return { data: null, error: { message: "Parametres de rotation invalides." } };
  }
  if (!/^[a-f0-9]{64}$/.test(args.p_key_hash ?? "")) {
    return { data: null, error: { message: "Parametres de rotation invalides." } };
  }
  if (!siteExistant) {
    return { data: { resultat: "site_introuvable" }, error: null };
  }
  for (const ligne of etat.lignes) {
    if (ligne.site_id === args.p_site_id && ligne.active) {
      ligne.active = false;
      ligne.revoked_at = new Date().toISOString();
    }
  }
  etat.seq += 1;
  const ligne = {
    id: `clef-${etat.seq}`,
    site_id: args.p_site_id,
    tenant_id: args.p_tenant_id,
    label: args.p_label ?? null,
    key_id_encrypted: args.p_key_id_encrypted,
    key_hash: args.p_key_hash,
    active: true,
    last_used_at: null,
    last_usage_request_count: 0,
    created_at: new Date().toISOString(),
    revoked_at: null,
    site: { name: nomSite },
  };
  etat.lignes.push(ligne);
  return {
    data: { resultat: "cle_api_rotationnee", id: ligne.id, created_at: ligne.created_at },
    error: null,
  };
}

const SITE_ID = "22222222-2222-4222-8222-222222222222";
const TENANT_ID = "11111111-1111-4111-8111-111111111111";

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

test("la rotation cree la premiere cle puis revoque l'ancienne atomiquement", async () => {
  const { client, etat } = creerFauxClient();

  const premiere = await rotaterCleApi(client, {
    siteId: SITE_ID,
    tenantId: TENANT_ID,
    label: "Intégration ERP",
  });
  assert.equal(premiere.ok, true);
  if (!premiere.ok) return;
  assert.match(premiere.cle.key, /^mgs_api_[A-Za-z0-9_-]{43}$/);
  assert.equal(premiere.cle.label, "Intégration ERP");
  assert.equal(etat.lignes.length, 1);
  assert.equal(etat.lignes[0].active, true);

  const seconde = await rotaterCleApi(client, {
    siteId: SITE_ID,
    tenantId: TENANT_ID,
  });
  assert.equal(seconde.ok, true);
  if (!seconde.ok) return;

  // Une seule cle active : l'ancienne est revoquee dans la meme transaction.
  const actives = etat.lignes.filter((ligne) => ligne.active);
  assert.equal(actives.length, 1);
  assert.equal(actives[0].id, seconde.cle.id);
  assert.equal(etat.lignes[0].active, false);
  assert.ok(etat.lignes[0].revoked_at, "l'ancienne cle doit porter revoked_at");

  // La cle en clair n'existe pas en base : seule son empreinte y dort.
  assert.equal(etat.lignes.some((ligne) => ligne.key_hash === seconde.cle.key), false);
  assert.equal(etat.lignes.every((ligne) => /^[a-f0-9]{64}$/.test(ligne.key_hash)), true);
  assert.equal(verifierCleApi(seconde.cle.key, etat.lignes[1].key_hash), true);
  assert.equal(verifierCleApi(premiere.cle.key, etat.lignes[0].key_hash), true);

  // Le hash stocke correspond a la cle renvoyee, et le prefixe est celui affichable.
  assert.equal(etat.rpcAppels.length, 2);
  assert.equal(etat.rpcAppels[1][0], "rotater_cle_api_site");
  assert.equal(etat.rpcAppels[1][1].p_key_hash, hacherCleApi(seconde.cle.key));
  assert.equal(etat.rpcAppels[1][1].p_key_id_encrypted, seconde.cle.prefixe);
});

test("la rotation refuse un site inexistant sans rien creer", async () => {
  const { client, etat } = creerFauxClient({ siteExistant: false });

  const resultat = await rotaterCleApi(client, { siteId: SITE_ID, tenantId: TENANT_ID });
  assert.equal(resultat.ok, false);
  if (resultat.ok) return;
  assert.equal(resultat.raison, "site_introuvable");
  assert.equal(etat.lignes.length, 0);
});

test("la revocation est idempotente et conserve la ligne pour l'audit", async () => {
  const { client, etat } = creerFauxClient();

  const cle = await rotaterCleApi(client, { siteId: SITE_ID, tenantId: TENANT_ID });
  assert.equal(cle.ok, true);
  if (!cle.ok) return;

  const premiere = await revoquerCleApi(client, cle.cle.id);
  assert.equal(premiere.ok, true);
  if (!premiere.ok) return;
  assert.equal(premiere.dejaRevoquee, false);
  assert.equal(etat.lignes[0].active, false);
  assert.ok(etat.lignes[0].revoked_at);
  const revoqueeEn = etat.lignes[0].revoked_at;

  // Deuxieme revocation : ok, et revoked_at n'est pas reecrit.
  const seconde = await revoquerCleApi(client, cle.cle.id);
  assert.equal(seconde.ok, true);
  if (!seconde.ok) return;
  assert.equal(seconde.dejaRevoquee, true);
  assert.equal(etat.lignes[0].revoked_at, revoqueeEn);

  // Une cle inconnue est introuvable, pas une erreur serveur.
  const inconnue = await revoquerCleApi(client, "99999999-9999-4999-8999-999999999999");
  assert.equal(inconnue.ok, false);
  if (inconnue.ok) return;
  assert.equal(inconnue.raison, "cle_introuvable");
});

test("la liste plate n'expose jamais le hash et nomme le site", async () => {
  const { client } = creerFauxClient({ nomSite: "Boutique Alpha" });

  await rotaterCleApi(client, { siteId: SITE_ID, tenantId: TENANT_ID, label: "Site public" });
  await rotaterCleApi(client, { siteId: SITE_ID, tenantId: TENANT_ID, label: "Site public 2" });

  const { cles, error } = await listerClesApi(client);
  assert.equal(error, undefined);
  assert.equal(cles.length, 2);
  for (const cle of cles) {
    assert.equal("key_hash" in cle, false);
    assert.equal("key" in cle, false);
    assert.equal(cle.siteName, "Boutique Alpha");
    assert.match(cle.prefixe, /^mgs_api_.{8}$/);
  }
  assert.equal(cles.filter((cle) => cle.active).length, 1);
  assert.equal(cles.filter((cle) => !cle.active).length, 1);
});

test("marquerCleApiUtilisee ne touche que la cle active", async () => {
  const { client, etat } = creerFauxClient();

  const premiere = await rotaterCleApi(client, { siteId: SITE_ID, tenantId: TENANT_ID });
  const seconde = await rotaterCleApi(client, { siteId: SITE_ID, tenantId: TENANT_ID });
  assert.equal(premiere.ok, true);
  assert.equal(seconde.ok, true);
  if (!premiere.ok || !seconde.ok) return;

  // L'ancienne cle (revoquee) ne doit pas etre marquee.
  const resultatAncienne = await marquerCleApiUtilisee(client, premiere.cle.id);
  assert.equal(resultatAncienne.ok, true);
  assert.equal(etat.lignes[0].last_used_at, null);
  assert.equal(etat.lignes[0].last_usage_request_count, 0);

  const resultatActive = await marquerCleApiUtilisee(client, seconde.cle.id);
  assert.equal(resultatActive.ok, true);
  assert.ok(etat.lignes[1].last_used_at);
  assert.equal(etat.lignes[1].last_usage_request_count, 1);

  // Le compteur s'incremente atomiquement, appel apres appel.
  await marquerCleApiUtilisee(client, seconde.cle.id);
  assert.equal(etat.lignes[1].last_usage_request_count, 2);
});

test("l'echec de l'increment n'annule pas la note d'usage", async () => {
  const { client, etat } = creerFauxClient();

  const premiere = await rotaterCleApi(client, { siteId: SITE_ID, tenantId: TENANT_ID });
  assert.equal(premiere.ok, true);
  if (!premiere.ok) return;

  // Migration 202611160004 non appliquee : la fonction n'existe pas encore.
  const rpcOriginal = client.rpc;
  client.rpc = (nom, args) => nom === "incrementer_compteur_cle_api"
    ? Promise.resolve({ data: null, error: { message: "function not found", code: "PGRST202" } })
    : rpcOriginal(nom, args);

  const resultat = await marquerCleApiUtilisee(client, premiere.cle.id);
  assert.equal(resultat.ok, true);
  assert.ok(etat.lignes[0].last_used_at, "la note d'usage doit etre posee meme sans la fonction");
  assert.equal(etat.lignes[0].last_usage_request_count, 0);
});

test("listerClesApi remonte le compteur d'appels, jamais le hash", async () => {
  const { client } = creerFauxClient();

  const cle = await rotaterCleApi(client, { siteId: SITE_ID, tenantId: TENANT_ID });
  assert.equal(cle.ok, true);
  if (!cle.ok) return;
  await marquerCleApiUtilisee(client, cle.cle.id);
  await marquerCleApiUtilisee(client, cle.cle.id);

  const { cles, error } = await listerClesApi(client);
  assert.equal(error, undefined);
  assert.equal(cles.length, 1);
  assert.equal(cles[0].compteurUtilisation, 2);
  assert.equal("key_hash" in cles[0], false);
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
