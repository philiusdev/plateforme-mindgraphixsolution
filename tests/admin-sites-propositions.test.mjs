import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";

const lire = (chemin) => readFileSync(new URL(chemin, import.meta.url), "utf8");

const {
  adressePubliqueInvalide,
  adressePubliqueReelle,
  corpsLiaisonAdresse,
  corpsLiaisonDepot,
  corpsLiaisonProjet,
  libelleLiaison,
  patchLiaisonSite,
  propositionPrioritaire,
  propositionsSite,
} = await import("../components/admin/liaison-site.ts");

function siteDe(patch = {}) {
  return {
    id: "11111111-1111-4111-8111-111111111111",
    name: "Site test",
    tenant: { name: "Client test", slug: "client-test" },
    url: "https://www.client-test.com",
    site_type: "vitrine",
    domain_expires_at: null,
    archived_at: null,
    public_access_disabled: false,
    public_access_verified: false,
    last_seen_at: null,
    template_version: "1",
    joignable: "joignable",
    actif: true,
    deploiement: {
      github_repository: "philiusdev/site-test",
      vercel_project_id: "prj_abc123",
      statut: "ready",
      updated_at: null,
    },
    ...patch,
  };
}

const sansLiaison = (patch = {}) =>
  siteDe({
    deploiement: { github_repository: null, vercel_project_id: null, statut: null, updated_at: null },
    ...patch,
  });

/* ------------------------------------------------------------------ *
 * Priorite des propositions, decidee sur les donnees de la ligne.    *
 * ------------------------------------------------------------------ */

test("adresse fictive sans projet : deployer d'abord (la reprise cree la vraie adresse), corriger en repli", () => {
  const site = sansLiaison({ url: "https://site-test.invalid", joignable: "injoignable" });
  assert.deepEqual(
    propositionsSite(site).map((proposition) => proposition.kind),
    ["vercel", "vercel-lier", "adresse", "depot"],
  );
  assert.equal(propositionPrioritaire(site).libelle, "Déployer sur Vercel");
});

test("sans projet Vercel et avec une vraie adresse : deployer, puis lier un projet, puis le depot", () => {
  const site = sansLiaison({ joignable: "injoignable" });
  assert.deepEqual(
    propositionsSite(site).map((proposition) => proposition.kind),
    ["vercel", "vercel-lier", "depot"],
  );
});

test("projet lie, depot manquant et site injoignable : le depot passe avant le redeploiement", () => {
  const site = siteDe({
    joignable: "injoignable",
    deploiement: { github_repository: null, vercel_project_id: "prj_abc123", statut: "ready", updated_at: null },
  });
  assert.deepEqual(
    propositionsSite(site).map((proposition) => proposition.kind),
    ["depot", "redeployer"],
  );
});

test("tout est lie mais le site ne repond pas : redeployer est la seule proposition", () => {
  const site = siteDe({ joignable: "injoignable" });
  assert.deepEqual(propositionsSite(site), [{ kind: "redeployer", libelle: "Redéployer" }]);
});

test("site sain, lie et joignable : aucune proposition ; site archive : aucune proposition non plus", () => {
  assert.deepEqual(propositionsSite(siteDe()), []);
  assert.equal(propositionPrioritaire(siteDe()), null);
  assert.deepEqual(propositionsSite(sansLiaison({ archived_at: "2026-01-01T00:00:00Z" })), []);
});

test("une adresse absente, illisible ou non HTTPS est invalide ; une vraie adresse HTTPS ne l'est pas", () => {
  for (const invalide of [null, undefined, "", "  ", "pas une adresse", "http://client.com", "https://client", "https://x.invalid", "https://user:secret@client.com"]) {
    assert.equal(adressePubliqueInvalide(invalide), true, String(invalide));
    assert.equal(adressePubliqueReelle(invalide), false, String(invalide));
  }
  assert.equal(adressePubliqueReelle("https://www.client.com"), true);
  assert.equal(adressePubliqueReelle("https://client.vercel.app"), true);
});

test("les libelles de liaison disent « non lie » seulement quand une adresse reelle existe", () => {
  assert.equal(libelleLiaison(true, true), "lié");
  assert.equal(libelleLiaison(true, false), "lié");
  assert.equal(libelleLiaison(false, true), "non lié");
  assert.equal(libelleLiaison(false, false), "non lié");
});

/* ------------------------------------------------------------------ *
 * Les corps de liaison : les cles exactes du contrat mgs.             *
 * ------------------------------------------------------------------ */

test("les payloads portent les cles url_publique, github_repository et vercel_project_id", () => {
  assert.deepEqual(corpsLiaisonAdresse("https://www.client.com/"), { url_publique: "https://www.client.com" });
  assert.deepEqual(corpsLiaisonDepot(" PhiliusDev/Site-Test "), { github_repository: "PhiliusDev/Site-Test" });
  assert.deepEqual(corpsLiaisonProjet("prj_abc123XYZ"), { vercel_project_id: "prj_abc123XYZ" });
  assert.equal(corpsLiaisonAdresse("https://x.invalid"), null);
  assert.equal(corpsLiaisonAdresse("http://client.com"), null);
  assert.equal(corpsLiaisonDepot("sans-format"), null);
  assert.equal(corpsLiaisonDepot("a/b/c"), null);
  assert.equal(corpsLiaisonProjet("abc123"), null);
});

test("patchLiaisonSite relaie en PATCH vers la route console et rend le lien renvoye par mgs", async () => {
  const original = globalThis.fetch;
  let capture = null;
  globalThis.fetch = async (url, init) => {
    capture = { url: String(url), init };
    return Response.json(
      {
        id: "11111111-1111-4111-8111-111111111111",
        slug: "site-test",
        url_publique: "https://www.client.com",
        github_repository: "PhiliusDev/Site-Test",
        vercel_project_id: null,
      },
      { status: 200 },
    );
  };
  try {
    const reponse = await patchLiaisonSite("11111111-1111-4111-8111-111111111111", {
      github_repository: "PhiliusDev/Site-Test",
    });
    assert.equal(capture.url, "/api/admin/sites/11111111-1111-4111-8111-111111111111");
    assert.equal(capture.init.method, "PATCH");
    assert.deepEqual(JSON.parse(capture.init.body), { github_repository: "PhiliusDev/Site-Test" });
    // Le lien affiche apres succes est celui renvoye par mgs, jamais reconstruit.
    assert.equal(reponse.url_publique, "https://www.client.com");
    assert.equal(reponse.github_repository, "PhiliusDev/Site-Test");
  } finally {
    globalThis.fetch = original;
  }
});

test("un refus mgs (404/409/503) est leve avec son message, jamais masque en succes", async () => {
  const original = globalThis.fetch;
  globalThis.fetch = async () =>
    Response.json({ error: "Ce dépôt GitHub est déjà relié à un autre site.", code: "DEPOT_DEJA_LIE" }, { status: 409 });
  try {
    await assert.rejects(
      () => patchLiaisonSite("11111111-1111-4111-8111-111111111111", { github_repository: "a/b" }),
      /déjà relié à un autre site/,
    );
  } finally {
    globalThis.fetch = original;
  }
});

/* ------------------------------------------------------------------ *
 * Le relais console : PATCH garde par sites.manage, motif proxyAdmin. *
 * ------------------------------------------------------------------ */

test("la route relais PATCH exige l'origine fiable et la permission sites.manage avant proxyAdmin", () => {
  const route = lire("../app/api/admin/sites/[siteId]/route.ts");
  assert.match(route, /export async function PATCH\(/);
  assert.match(route, /verifierOrigineMutation\(request\)/);
  assert.match(route, /requirePlatformPermission\(request, "sites\.manage"\)/);
  assert.match(route, /proxyAdmin\(request, \{\s*chemin: `\/v1\/admin\/sites\/\$\{encodeURIComponent\(siteId\)\}`/);
});

/* ------------------------------------------------------------------ *
 * La liste : une action primaire par ligne, les autres en Options.    *
 * ------------------------------------------------------------------ */

test("la liste rend la proposition executable prioritaire en bouton et les suivantes dans le menu Options", () => {
  const tableau = lire("../components/admin/tableau-sites.tsx");
  assert.match(tableau, /propositionsExecutables\(/);
  assert.match(tableau, /const primaire = executables\[0\] \?\? null;/);
  assert.match(tableau, /const propositionsSecondaires = executables\.slice\(1\);/);
  assert.match(tableau, /className=\{styles\.boutonProposition\}/);
  assert.match(tableau, /propositionsSecondaires\.map\(\(proposition\) =>/);
  assert.match(tableau, /lancerExecutable\(site, proposition\)/);
  assert.match(tableau, /lancerExecutable\(site, primaire\)/);
});

test("deployer et redeployer s'executent depuis la liste via les demandeurs partages de la fiche", () => {
  const tableau = lire("../components/admin/tableau-sites.tsx");
  // Meme confirmation + code personnel que la fiche : la liste appelle les
  // demandeurs exportes d'operations-site.tsx, sans recopier leurs appels.
  assert.match(tableau, /import \{ demanderPremierDeploiement, demanderRedeploiement \} from "\.\/operations-site";/);
  assert.match(tableau, /demanderPremierDeploiement\(\{/);
  assert.match(tableau, /demanderRedeploiement\(\{/);
  assert.doesNotMatch(tableau, /fetchAvecReauthentification\("\/api\/admin\/sites\/deploy"/);
  // Le renvoi a la fiche reste pour le cas sans candidat detecte.
  assert.match(tableau, /ouvrirFiche\(site, "development"\)/);
  assert.match(tableau, /sectionInitiale=\{sectionFicheDemandee\}/);
  // Le dialogue d'edition existant porte encore les replis manuels.
  assert.match(tableau, /champ: "depot"/);
  assert.match(tableau, /champ: "projet"/);
  assert.match(tableau, /viaLiaison: true/);
  assert.match(tableau, /patchLiaisonSite\(edition\.site\.id, corps\)/);
});

test("les libelles « absent » trompeurs disparaissent de la liste au profit de libelleLiaison", () => {
  const tableau = lire("../components/admin/tableau-sites.tsx");
  assert.doesNotMatch(tableau, /GitHub · \{repo \? "lié" : "absent"\}/);
  assert.doesNotMatch(tableau, /Vercel · \{site\.deploiement\?\.\vercel_project_id \? "lié" : "absent"\}/);
  assert.match(tableau, /GitHub · \{libelleLiaison\(Boolean\(repo\), urlReelle\)\}/);
  assert.match(tableau, /Vercel · \{libelleLiaison\(Boolean\(site\.deploiement\?\.vercel_project_id\), urlReelle\)\}/);
});

test("une adresse fictive n'est jamais rendue comme un lien dans la liste", () => {
  const tableau = lire("../components/admin/tableau-sites.tsx");
  assert.match(tableau, /site\.url && urlSite && urlReelle \?/);
  assert.match(tableau, /\{site\.url\} · adresse à corriger/);
});

/* ------------------------------------------------------------------ *
 * La fiche : formulaire de liaison garde par sites.manage.            *
 * ------------------------------------------------------------------ */

test("la fiche expose les trois champs de liaison pre-remplis, gardes par sites_manage", () => {
  const fiche = lire("../components/admin/fiche-site.tsx");
  assert.match(fiche, /id="liaison-adresse"/);
  assert.match(fiche, /id="liaison-depot"/);
  assert.match(fiche, /id="liaison-projet"/);
  assert.match(fiche, /setAdresseLiaison\(urlDetail\)/);
  assert.match(fiche, /disabled=\{permissions\?\.sites_manage !== true \|\| sauvegardeLiaison\}/);
  assert.match(fiche, /Lecture seule : la liaison du site exige le droit de gestion des sites\./);
});

test("la fiche envoie les seuls champs modifies, affiche le lien renvoye et recharge le detail", () => {
  const fiche = lire("../components/admin/fiche-site.tsx");
  assert.match(fiche, /patchLiaisonSite\(site\.id, corps\)/);
  assert.match(fiche, /Adresse publique : \$\{reponse\.url_publique\}/);
  assert.match(fiche, /setTentative\(\(valeur\) => valeur \+ 1\)/);
  assert.match(fiche, /onLiaisonMiseAJour\?\.\(\)/);
  assert.match(fiche, /adressePubliqueInvalide\(detail\?\.url\) \? null : urlHttpExterne\(detail\?\.url\)/);
});

test("le parent relit la page des sites apres une liaison reussie", () => {
  const dashboard = lire("../components/admin-dashboard.tsx");
  assert.match(dashboard, /onLiaisonMiseAJour=\{\(\) => void lire\(\["sites"\]\)\}/);
});
