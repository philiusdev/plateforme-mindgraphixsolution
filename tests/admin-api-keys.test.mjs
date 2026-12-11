import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import test from "node:test";

import {
  genererCleApi,
  hacherCleApi,
  revoquerCleApi,
  rotaterCleApi,
  verifierCleApi,
} from "../lib/api-keys.ts";

const lire = (chemin) => readFile(new URL(chemin, import.meta.url), "utf8");

const SITE_A = "aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa";
const SITE_B = "bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb";
const TENANT_A = "11111111-1111-4111-8111-111111111111";
const TENANT_B = "22222222-2222-4222-8222-222222222222";
const SECRET_LEGACY = "secret-technique-du-site-0123456789abcdef";
const ENDPOINT = "https://plateforme.exemple.fr/api/v1/activity";

/**
 * Client factice pour le flux d'authentification complet : site_credentials,
 * api_keys, sites (+jointure tenants), et les RPC de la plateforme
 * (taux de requetes, acces facturation, presence, usage, journal d'audit).
 * Il recopie le comportement SQL, pas ses details internes.
 */
function creerFauxAuth({ admis = true, accesBloque = false, tenantAStatut = "active", tenantBStatut = "active" } = {}) {
  const etat = { lignes: [], sites: [], credentials: [], journal: [], compteurPresence: 0, seq: 0 };

  etat.sites.push(
    { id: SITE_A, tenant_id: TENANT_A, archived_at: null, tenant: { status: tenantAStatut } },
    { id: SITE_B, tenant_id: TENANT_B, archived_at: null, tenant: { status: tenantBStatut } },
  );
  etat.credentials.push(
    { key_id: "mgs_site_a", site_id: SITE_A, secret_hash: hacherCleApi(SECRET_LEGACY), revoked_at: null },
    { key_id: "mgs_site_b", site_id: SITE_B, secret_hash: hacherCleApi(SECRET_LEGACY), revoked_at: null },
  );

  function insererCle({ siteId, tenantId, cle, label = null, active = true, revoked_at = null, replaced_at = null, grace_until = null, created_at = null }) {
    etat.seq += 1;
    const ligne = {
      id: `clef-${etat.seq}`,
      site_id: siteId,
      tenant_id: tenantId,
      label,
      key_id_encrypted: cle.slice(0, 16),
      key_hash: hacherCleApi(cle),
      active,
      last_used_at: null,
      last_usage_request_count: 0,
      created_at: created_at ?? new Date().toISOString(),
      revoked_at,
      replaced_at,
      grace_until,
      site: siteId === SITE_A ? { name: "Site Alpha" } : { name: "Site Beta" },
    };
    etat.lignes.push(ligne);
    return ligne;
  }

  function correspond(ligne, filtres) {
    return filtres.every(([op, colonne, valeur]) => {
      if (op === "eq") return ligne[colonne] === valeur;
      if (op === "is") return valeur === null ? ligne[colonne] == null : ligne[colonne] === valeur;
      return true;
    });
  }

  function selectBuilder(table) {
    return (colonnes) => {
      const filtres = [];
      let ordre = null;
      const builder = {
        eq(colonne, valeur) { filtres.push(["eq", colonne, valeur]); return builder; },
        is(colonne, valeur) { filtres.push(["is", colonne, valeur]); return builder; },
        order(colonne, options = {}) {
          ordre = { colonne, ascendant: options.ascending !== false };
          return builder;
        },
        async maybeSingle() {
          const source = table === "sites" ? etat.sites
            : table === "site_credentials" ? etat.credentials
            : etat.lignes;
          const trouvee = source.find((ligne) => correspond(ligne, filtres));
          if (!trouvee) return { data: null, error: null };
          const copie = { ...trouverAvecJointure(table, trouvee) };
          return { data: copie, error: null };
        },
        then(resolve, reject) {
          const source = table === "sites" ? etat.sites
            : table === "site_credentials" ? etat.credentials
            : etat.lignes;
          let vues = source.filter((ligne) => correspond(ligne, filtres));
          if (ordre) {
            vues = [...vues].sort((a, b) => {
              const x = a[ordre.colonne] ?? "";
              const y = b[ordre.colonne] ?? "";
              const signe = x < y ? -1 : x > y ? 1 : 0;
              return signe * (ordre.ascendant ? 1 : -1);
            });
          }
          return Promise.resolve({ data: vues.map((ligne) => ({ ...trouverAvecJointure(table, ligne) })), error: null }).then(resolve, reject);
        },
      };
      void colonnes;
      return builder;
    };
  }

  function trouverAvecJointure(table, ligne) {
    if (table !== "api_keys" || !ligne.site) return ligne;
    return { ...ligne };
  }

  function from(table) {
    return {
      select: selectBuilder(table),
      update(patch) {
        const filtres = [];
        const appliquees = () => {
          const modifiees = [];
          const source = table === "api_keys" ? etat.lignes : [];
          for (const ligne of source) {
            if (!correspond(ligne, filtres)) continue;
            Object.assign(ligne, patch);
            modifiees.push(ligne);
          }
          return modifiees;
        };
        const builder = {
          eq(colonne, valeur) { filtres.push(["eq", colonne, valeur]); return builder; },
          is(colonne, valeur) { filtres.push(["is", colonne, valeur]); return builder; },
          select() {
            return Promise.resolve({ data: appliquees().map((ligne) => ({ id: ligne.id })), error: null });
          },
          then(resolve, reject) {
            return Promise.resolve({ data: appliquees().map((ligne) => ({ ...ligne })), error: null }).then(resolve, reject);
          },
        };
        return builder;
      },
    };
  }

  function rpc(nom, args) {
    if (nom === "tenant_access_blocked") return Promise.resolve({ data: accesBloque, error: null });
    if (nom === "api_requete_admise") return Promise.resolve({ data: admis, error: null });
    if (nom === "noter_presence_site") {
      etat.compteurPresence += 1;
      return Promise.resolve({ data: true, error: null });
    }
    if (nom === "noter_usage_cle_api") {
      const ligne = etat.lignes.find((l) => l.id === args?.p_key_id);
      if (ligne && cleUtilisable(ligne)) {
        ligne.last_used_at = new Date().toISOString();
        ligne.last_usage_request_count = (ligne.last_usage_request_count ?? 0) + 1;
      }
      return Promise.resolve({ data: null, error: null });
    }
    if (nom === "rotater_cle_api_site") {
      const grace = /^(\d+) hours$/.exec(String(args.p_grace ?? "24 hours"))?.[1];
      const heures = grace === undefined ? 24 : Number(grace);
      const graceFin = new Date(Date.now() + heures * 3_600_000).toISOString();
      const site = etat.sites.find((s) => s.id === args.p_site_id && s.tenant_id === args.p_tenant_id);
      if (!site) return Promise.resolve({ data: { resultat: "site_introuvable" }, error: null });
      for (const ligne of etat.lignes) {
        if (ligne.site_id === args.p_site_id && ligne.active) {
          ligne.active = false;
          ligne.replaced_at = new Date().toISOString();
          ligne.grace_until = graceFin;
        }
      }
      if (!/^[a-f0-9]{64}$/.test(String(args.p_key_hash))) {
        return Promise.resolve({ data: null, error: { message: "Parametres de rotation invalides." } });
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
        replaced_at: null,
        grace_until: null,
        site: site.id === SITE_A ? { name: "Site Alpha" } : { name: "Site Beta" },
      };
      etat.lignes.push(ligne);
      return Promise.resolve({
        data: { resultat: "cle_api_rotationnee", id: ligne.id, created_at: ligne.created_at, grace_until: graceFin },
        error: null,
      });
    }
    if (nom === "journaliser_action") {
      etat.journal.push({ ...args });
      return Promise.resolve({ data: etat.journal.length, error: null });
    }
    return Promise.resolve({ data: null, error: { message: `rpc non simule : ${nom}` } });
  }

  return { client: { from, rpc }, etat, insererCle };
}

function cleUtilisable(ligne) {
  if (ligne.revoked_at) return false;
  if (ligne.active) return true;
  if (ligne.replaced_at && ligne.grace_until) return Date.parse(ligne.grace_until) > Date.now();
  return false;
}

function requete({ headers = {}, url = ENDPOINT } = {}) {
  return new Request(url, { headers });
}

test("verifierCleApi : aller-retour generation, empreinte, verification", () => {
  for (let i = 0; i < 25; i += 1) {
    const cle = genererCleApi();
    assert.equal(verifierCleApi(cle, hacherCleApi(cle)), true);
    assert.equal(verifierCleApi(genererCleApi(), hacherCleApi(cle)), false);
  }
});

test("revocation retiree : la fonction refuse explicitement sans modifier la ligne", async () => {
  const { client, insererCle } = creerFauxAuth();
  const cleA = genererCleApi();
  const ligne = insererCle({ siteId: SITE_A, tenantId: TENANT_A, cle: cleA });

  const premiere = await revoquerCleApi(client, ligne.id);
  assert.deepEqual(premiere, { ok: false, raison: "revocation_echouee" });

  // La ligne factice n'a pas ete touchee : aucune revocation n'a eu lieu.
  assert.equal(ligne.active, true);
  assert.equal(ligne.revoked_at, null);
});

test("rotation retiree : refus explicite, aucune nouvelle cle creee", async () => {
  const { client, etat, insererCle } = creerFauxAuth();
  const cleA = genererCleApi();
  insererCle({ siteId: SITE_A, tenantId: TENANT_A, cle: cleA });

  const rotation = await rotaterCleApi(client, { siteId: SITE_A, tenantId: TENANT_A, graceHeures: 24 });
  assert.deepEqual(rotation, { ok: false, raison: "rotation_refusee" });
  assert.equal(etat.lignes.length, 1, "aucune ligne de cle ne doit etre creee");
  assert.equal(JSON.stringify(rotation).includes(cleA), false);
});

test("les routes v1 api-keys sont arretees en 410 et la rotation admin refuse sans secret", async () => {
  const liste = await lire("../app/api/v1/api-keys/route.ts");
  assert.match(liste, /ARRET_CLES_API_V1/);
  assert.doesNotMatch(liste, /auth\.supabase|key_hash|listerClesSite/);

  const detail = await lire("../app/api/v1/api-keys/[id]/route.ts");
  assert.match(detail, /ARRET_CLES_API_V1/);
  assert.doesNotMatch(detail, /auth\.supabase|key_hash|\.eq\("site_id"/);

  const rotationAdmin = await lire("../app/api/v1/admin/keys/rotate/route.ts");
  assert.match(rotationAdmin, /ARRET_CLES_API_V1/);
  assert.doesNotMatch(rotationAdmin, /key_hash|rotaterCleApi/);
});

test("la documentation decrit le branchement x-api-key et l'etat de preuve", async () => {
  const doc = await lire("../docs/acces-api-v1.md");
  assert.match(doc, /x-api-key/);
  assert.match(doc, /202611160007/);
});
