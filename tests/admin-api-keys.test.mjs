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

  // Note d'usage posee par le chemin cle API.
  const ligne = etat.lignes.find((l) => l.site_id === SITE_A);
  assert.ok(ligne.last_used_at, "last_used_at doit etre note");
  assert.equal(ligne.last_usage_request_count, 1);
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

  // Le scoping des routes v1 filtre par le site porte par l'authentification :
  // aucune ligne du site B n'apparait depuis l'identite A.
  const { cles } = await listerClesSite(client, auth.siteId);
  assert.ok(cles.length >= 1);
  assert.ok(cles.every((c) => c.siteId === SITE_A));
  assert.ok(cles.every((c) => c.prefixe !== cleB.slice(0, 16)));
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

test("revocation immediate : la cle refusee des la revocation, idempotente deux fois", async () => {
  const { client, etat, insererCle } = creerFauxAuth();
  const cleA = genererCleApi();
  const ligne = insererCle({ siteId: SITE_A, tenantId: TENANT_A, cle: cleA });

  const avant = await authentifierRequete(requete({ headers: { "x-api-key": cleA } }), {}, client);
  assert.equal("error" in avant, false);

  const premiere = await revoquerCleApi(client, ligne.id);
  assert.equal(premiere.ok, true);
  if (!premiere.ok) return;
  assert.equal(premiere.dejaRevoquee, false);

  const apres = await authentifierRequete(requete({ headers: { "x-api-key": cleA } }), {}, client);
  assert.equal(apres.status, 401);
  assert.equal(apres.error, "Non autorisé");

  // Deuxieme revocation : succes silencieux, pas d'erreur.
  const seconde = await revoquerCleApi(client, ligne.id);
  assert.equal(seconde.ok, true);
  if (!seconde.ok) return;
  assert.equal(seconde.dejaRevoquee, true);

  // Le refus de cle revoquee est journalise avec la raison, sans secret.
  const refus = etat.journal.find((j) => j.p_action === "cle_api_refusee" && j.p_detail?.raison === "cle_revoquee");
  assert.ok(refus, "le refus cle_revoquee doit etre journalise");
  assert.equal(JSON.stringify(refus).includes(cleA), false);
});

test("rotation : l'ancienne cle reste acceptee en grace puis est refusee apres le delai", async () => {
  const { client, insererCle } = creerFauxAuth();
  const cleA = genererCleApi();
  insererCle({ siteId: SITE_A, tenantId: TENANT_A, cle: cleA });

  // Rotation avec grace de 24 heures : l'ancienne est encore acceptee.
  const rotation = await rotaterCleApi(client, { siteId: SITE_A, tenantId: TENANT_A, graceHeures: 24 });
  assert.equal(rotation.ok, true);
  if (!rotation.ok) return;
  const nouvelleCle = rotation.cle.key;
  assert.match(nouvelleCle, /^mgs_api_[A-Za-z0-9_-]{43}$/);
  assert.notEqual(nouvelleCle, cleA);

  const pendantGrace = await authentifierRequete(requete({ headers: { "x-api-key": cleA } }), {}, client);
  assert.equal("error" in pendantGrace, false, "la cle en grace doit encore passer");
  if ("error" in pendantGrace) return;
  assert.equal(pendantGrace.siteId, SITE_A);

  const nouvelle = await authentifierRequete(requete({ headers: { "x-api-key": nouvelleCle } }), {}, client);
  assert.equal("error" in nouvelle, false, "la nouvelle cle doit passer");
});

test("rotation a grace nulle : l'ancienne cle est refusee immediatement (grace_expiree journalisee)", async () => {
  const { client, etat, insererCle } = creerFauxAuth();
  const cleA = genererCleApi();
  insererCle({ siteId: SITE_A, tenantId: TENANT_A, cle: cleA });

  const rotation = await rotaterCleApi(client, { siteId: SITE_A, tenantId: TENANT_A, graceHeures: 0 });
  assert.equal(rotation.ok, true);
  if (!rotation.ok) return;

  const res = await authentifierRequete(requete({ headers: { "x-api-key": cleA } }), {}, client);
  assert.equal(res.status, 401);
  const refus = etat.journal.find((j) => j.p_action === "cle_api_refusee");
  assert.ok(refus, "le refus grace_expiree doit etre journalise");
  assert.equal(refus.p_detail?.raison, "grace_expiree");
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
  const { client, insererCle } = creerFauxAuth();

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
  assert.equal(rotation.ok, true);
  if (!rotation.ok) return;
  const cleRotation = rotation.cle.key;

  const { cles: clesAdmin } = await listerClesApi(client);
  const { cles: clesSite } = await listerClesSite(client, SITE_A);
  const revocation = await revoquerCleApi(client, clesAdmin[0].id);

  const payloads = [
    { nom: "liste admin", valeur: { cles: clesAdmin } },
    { nom: "liste site", valeur: { cles: clesSite } },
    { nom: "revocation", valeur: revocation },
  ];

  for (const { nom, valeur } of payloads) {
    const json = JSON.stringify(valeur);
    for (const secret of secretsConnus) {
      assert.equal(json.includes(secret), false, `${nom} ne doit pas contenir de secret`);
    }
    assert.equal(json.includes(cleRotation), false);
    assert.equal(json.includes(hacherCleApi(cleRotation)), false);
  }

  // Seule la reponse de creation transporte le secret, une fois.
  const jsonRotation = JSON.stringify(rotation);
  assert.equal(jsonRotation.split(cleRotation).length - 1, 1, "la cle n'apparait qu'une fois");
});

test("les routes v1 api-keys filtrent par le site authentifie et n'exposent pas de secret", async () => {
  const liste = await lire("../app/api/v1/api-keys/route.ts");
  assert.match(liste, /listerClesSite\(auth\.supabase,\s*auth\.siteId\)/);
  assert.doesNotMatch(liste, /key_hash/);

  const detail = await lire("../app/api/v1/api-keys/[id]/route.ts");
  const occurrences = detail.match(/\.eq\("site_id",\s*(auth\.siteId|siteId)\)/g) ?? [];
  assert.ok(occurrences.length >= 3, "lecture, renommage et revocation filtrent par le site");
  assert.doesNotMatch(detail, /key_hash/);

  const rotationAdmin = await lire("../app/api/v1/admin/keys/rotate/route.ts");
  assert.match(rotationAdmin, /rotaterCleApi\(auth\.supabase/);
  assert.doesNotMatch(rotationAdmin, /key_hash/);
});

test("la route admin de revocation exige confirmer et journalise sans secret", async () => {
  const revoke = await lire("../app/api/admin/securite/cles-api/[id]/route.ts");
  assert.match(revoke, /z\.literal\(true\)/);
  assert.match(revoke, /revoquerCleApi\(admin/);
  assert.match(revoke, /journaliserAction\(admin/);
  assert.match(revoke, /"cle_api_revoquee"|"cle_api_deja_revoquee"/);
  assert.doesNotMatch(revoke, /key_hash/);

  const liste = await lire("../app/api/admin/securite/cles-api/route.ts");
  assert.doesNotMatch(liste, /key_hash/);
  assert.doesNotMatch(liste, /journaliserAction/);
  assert.match(liste, /alerteInactivite/);
  assert.match(liste, /clesSansUsage30Jours/);
});

test("la documentation decrit le branchement x-api-key et l'etat de preuve", async () => {
  const doc = await lire("../docs/acces-api-v1.md");
  assert.match(doc, /x-api-key/);
  assert.match(doc, /202611160007/);
});
