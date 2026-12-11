import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import test from "node:test";

import {
  genererCleApi,
  hacherCleApi,
  listerClesApi,
  listerClesSite,
  revoquerCleApi,
  rotaterCleApi,
  verifierCleApi,
} from "../lib/api-keys.ts";
import { authentifierRequete } from "../lib/site-auth.ts";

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

test("mgs_api est acceptee pour le site A et l'identite vient de la cle, jamais de la requete", async () => {
  const { client, etat, insererCle } = creerFauxAuth();
  const cleA = genererCleApi();
  insererCle({ siteId: SITE_A, tenantId: TENANT_A, cle: cleA });

  // La requete tente de pousser une identite du site B : elle n'est pas lue.
  const res = await authentifierRequete(requete({
    headers: { "x-api-key": cleA, "x-site-id": SITE_B, "x-tenant-id": TENANT_B },
    url: `${ENDPOINT}?site_id=${SITE_B}`,
  }), {}, client);

  assert.equal("error" in res, false, JSON.stringify(res));
  if ("error" in res) return;
  assert.equal(res.siteId, SITE_A);
  assert.equal(res.tenantId, TENANT_A);

  // La note d'usage est retiree avec la table des cles : le chemin cle API
  // n'incremente plus aucun compteur, et ne le presente pas comme fait.
  const ligne = etat.lignes.find((l) => l.site_id === SITE_A);
  assert.equal(ligne.last_used_at, null, "aucune note d'usage ne doit etre posee");
  assert.equal(ligne.last_usage_request_count, 0);
});

test("les donnees du site B sont inatteignables avec la cle du site A", async () => {
  const { client, insererCle } = creerFauxAuth();
  const cleA = genererCleApi();
  const cleB = genererCleApi();
  insererCle({ siteId: SITE_A, tenantId: TENANT_A, cle: cleA });
  insererCle({ siteId: SITE_B, tenantId: TENANT_B, cle: cleB });

  const auth = await authentifierRequete(requete({ headers: { "x-api-key": cleA } }), {}, client);
  if ("error" in auth) return assert.fail("la cle du site A doit etre acceptee");
  assert.equal(auth.siteId, SITE_A);

  // La liste des cles est retiree : refus explicite, donc aucune ligne du
  // site B (ni du site A) ne peut apparaitre depuis l'identite A.
  const { cles, error } = await listerClesSite(client, auth.siteId);
  assert.equal(error, "liste_indisponible");
  assert.deepEqual(cles, []);
});

test("la cle du site B seule authentifie le site B (jamais le site A)", async () => {
  const { client, insererCle } = creerFauxAuth();
  const cleB = genererCleApi();
  insererCle({ siteId: SITE_B, tenantId: TENANT_B, cle: cleB });

  const res = await authentifierRequete(requete({ headers: { "x-api-key": cleB } }), {}, client);
  if ("error" in res) return assert.fail("la cle du site B doit etre acceptee");
  assert.equal(res.siteId, SITE_B);
  assert.equal(res.tenantId, TENANT_B);
});

test("un refus mgs_api est un 401 sans detail et chaque refus est journalise sans la cle", async () => {
  const { client, insererCle } = creerFauxAuth();
  const cleA = genererCleApi();
  insererCle({ siteId: SITE_A, tenantId: TENANT_A, cle: cleA });

  const cleInconnue = genererCleApi();
  const res = await authentifierRequete(requete({ headers: { "x-api-key": cleInconnue } }), {}, client);
  assert.equal(res.status, 401);
  assert.equal(res.error, "Non autorisé");
  assert.equal(JSON.stringify(res).includes("mgs_api_"), false, "aucune fuite du prefixe dans le 401");

  // Meme forme de reponse pour une cle revoquee : indistinguable.
  const cleRevoquee = genererCleApi();
  insererCle({ siteId: SITE_A, tenantId: TENANT_A, cle: cleRevoquee, revoked_at: new Date().toISOString(), active: false });
  const res2 = await authentifierRequete(requete({ headers: { "x-api-key": cleRevoquee } }), {}, client);
  assert.equal(res2.status, 401);
  assert.equal(res2.error, res.error, "le 401 ne distingue pas cle inconnue et cle revoquee");
});

test("les refus sont journalises (cle_api_refusee) sans la cle ni son prefixe ni son empreinte", async () => {
  const { client, etat, insererCle } = creerFauxAuth();
  const cleA = genererCleApi();
  insererCle({ siteId: SITE_A, tenantId: TENANT_A, cle: cleA });

  const cleInconnue = genererCleApi();
  await authentifierRequete(requete({ headers: { "x-api-key": cleInconnue } }), {}, client);
  await authentifierRequete(requete({ headers: { "x-api-key": "mgs_api_trop-court" } }), {}, client);

  const entrees = etat.journal.filter((j) => j.p_action === "cle_api_refusee");
  assert.equal(entrees.length, 2);
  for (const entree of entrees) {
    const json = JSON.stringify(entree);
    assert.equal(json.includes(cleInconnue), false, "la cle presentee n'est pas journalisee");
    assert.equal(json.includes(cleInconnue.slice(0, 16)), false, "le prefixe n'est pas journalise");
    assert.equal(json.includes(hacherCleApi(cleInconnue)), false, "l'empreinte n'est pas journalisee");
    assert.equal(json.includes("mgs_api_trop-court"), false, "la forme invalide n'est pas journalisee");
    assert.ok(["cle_introuvable", "format_invalide"].includes(entree.p_detail?.raison));
    assert.equal(entree.p_cible, "api_keys");
    assert.equal(entree.p_acteur, "api_key");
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

test("meme limite de debit pour les deux chemins d'authentification", async () => {
  const { client, insererCle } = creerFauxAuth({ admis: false });
  const cleA = genererCleApi();
  insererCle({ siteId: SITE_A, tenantId: TENANT_A, cle: cleA });

  const mgs = await authentifierRequete(requete({ headers: { "x-api-key": cleA } }), {}, client);
  assert.equal(mgs.status, 429);

  const legacy = await authentifierRequete(
    requete({ headers: { "x-site-key": "mgs_site_a", authorization: `Bearer ${SECRET_LEGACY}` } }),
    {},
    client,
  );
  assert.equal(legacy.status, 429);
});

test("meme suspension d'espace pour les deux chemins", async () => {
  const { client, insererCle } = creerFauxAuth({ tenantAStatut: "suspended" });
  const cleA = genererCleApi();
  insererCle({ siteId: SITE_A, tenantId: TENANT_A, cle: cleA });

  const mgs = await authentifierRequete(requete({ headers: { "x-api-key": cleA } }), {}, client);
  assert.equal(mgs.status, 403);

  const legacy = await authentifierRequete(
    requete({ headers: { "x-site-key": "mgs_site_a", authorization: `Bearer ${SECRET_LEGACY}` } }),
    {},
    client,
  );
  assert.equal(legacy.status, 403);
});

test("le chemin legacy x-site-key + Bearer reste inchange", async () => {
  const { client } = creerFauxAuth();
  const res = await authentifierRequete(
    requete({ headers: { "x-site-key": "mgs_site_a", authorization: `Bearer ${SECRET_LEGACY}` } }),
    {},
    client,
  );
  assert.equal("error" in res, false);
  if ("error" in res) return;
  assert.equal(res.siteId, SITE_A);
  assert.equal(res.cleApiId, undefined, "le chemin legacy n'expose pas de cleApiId");
});

test("aucun payload JSON ne contient de cle en clair ni d'empreinte stockee (fuzz)", async () => {
  const { client, etat, insererCle } = creerFauxAuth();

  const secretsConnus = [];
  for (let i = 0; i < 5; i += 1) {
    const cle = genererCleApi();
    // Le prefixe public (16 premiers caracteres) est affiche volontairement
    // par la console et les listes : il n'est pas secret. Ce qui ne doit
    // jamais apparaitre : le jeton complet et son empreinte stockee.
    secretsConnus.push(cle, hacherCleApi(cle));
    insererCle({ siteId: SITE_A, tenantId: TENANT_A, cle });
  }

  const rotation = await rotaterCleApi(client, { siteId: SITE_A, tenantId: TENANT_A, graceHeures: 24 });
  assert.deepEqual(rotation, { ok: false, raison: "rotation_refusee" });

  const { cles: clesAdmin, error: erreurAdmin } = await listerClesApi(client);
  const { cles: clesSite, error: erreurSite } = await listerClesSite(client, SITE_A);
  assert.equal(erreurAdmin, "liste_indisponible");
  assert.equal(erreurSite, "liste_indisponible");
  const revocation = await revoquerCleApi(client, etat.lignes[0].id);

  const payloads = [
    { nom: "liste admin", valeur: { cles: clesAdmin } },
    { nom: "liste site", valeur: { cles: clesSite } },
    { nom: "revocation", valeur: revocation },
    { nom: "rotation", valeur: rotation },
  ];

  for (const { nom, valeur } of payloads) {
    const json = JSON.stringify(valeur);
    for (const secret of secretsConnus) {
      assert.equal(json.includes(secret), false, `${nom} ne doit pas contenir de secret`);
    }
  }
});

test("les routes v1 api-keys sont arretees en 410 et la rotation admin refuse sans secret", async () => {
  const liste = await lire("../app/api/v1/api-keys/route.ts");
  assert.match(liste, /ARRET_CLES_API_V1/);
  assert.doesNotMatch(liste, /auth\.supabase|key_hash|listerClesSite/);

  const detail = await lire("../app/api/v1/api-keys/[id]/route.ts");
  assert.match(detail, /ARRET_CLES_API_V1/);
  assert.doesNotMatch(detail, /auth\.supabase|key_hash|\.eq\("site_id"/);

  const rotationAdmin = await lire("../app/api/v1/admin/keys/rotate/route.ts");
  assert.match(rotationAdmin, /rotaterCleApi\(auth\.supabase/);
  assert.doesNotMatch(rotationAdmin, /key_hash/);
});

test("la documentation decrit le branchement x-api-key et l'etat de preuve", async () => {
  const doc = await lire("../docs/acces-api-v1.md");
  assert.match(doc, /x-api-key/);
  assert.match(doc, /202611160007/);
});
