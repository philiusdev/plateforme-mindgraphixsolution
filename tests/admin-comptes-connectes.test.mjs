import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { randomBytes } from "node:crypto";
import test from "node:test";

import {
  COLONNES_COMPTE_PUBLIC,
  apercuJeton,
  chiffrementComptesDisponible,
  chiffrerJeton,
  dechiffrerJeton,
  retryApresSecondes,
  verifierJetonFournisseur,
} from "../lib/comptes-fournisseurs.ts";
import { roleAutorisePermission } from "../lib/permissions-administration.ts";

const lire = (chemin) => readFileSync(new URL(chemin, import.meta.url), "utf8");

const routesComptes = lire("../app/api/admin/development/comptes/route.ts");
const routeVerifier = lire("../app/api/admin/development/comptes/verifier/route.ts");
const routeMode = lire("../app/api/admin/development/comptes/mode/route.ts");
const ui = lire("../components/admin/comptes-fournisseurs.tsx");
const menuCompte = lire("../components/admin/menu-compte.tsx");

const JETON_GITHUB = "github_pat_11ABCDEFG0123456789_abcdefghijklmnopqrstuvwxyz";
const JETON_VERCEL = "vercel_token_abcdefghijklmnopqrstuvwx";

function executerAvecFetch(simule) {
  const precedent = globalThis.fetch;
  const appels = [];
  globalThis.fetch = async (url, init) => {
    appels.push({ url: String(url), init });
    return simule(String(url), init);
  };
  return {
    appels,
    retablir() {
      globalThis.fetch = precedent;
    },
  };
}

function reponse(statut, corps, entetes = {}) {
  return new Response(JSON.stringify(corps), {
    status: statut,
    headers: { "Content-Type": "application/json", ...entetes },
  });
}

test("GitHub : succes quand l'identite et la sonde de depots passent", async () => {
  const espion = executerAvecFetch((url) => {
    if (url === "https://api.github.com/user") {
      return reponse(200, { login: "philiusdev", name: "Philippe" }, { "x-oauth-scopes": "repo,read:org" });
    }
    if (url.startsWith("https://api.github.com/user/repos")) {
      return reponse(200, []);
    }
    throw new Error(`URL inattendue : ${url}`);
  });
  try {
    const resultat = await verifierJetonFournisseur("github", JETON_GITHUB, null);
    assert.equal("erreur" in resultat, false);
    if (!("erreur" in resultat)) {
      assert.equal(resultat.login, "philiusdev");
      assert.equal(resultat.team_id, null);
      assert.equal(resultat.avertissement, null);
      const serialise = JSON.stringify(resultat);
      assert.ok(!serialise.includes(JETON_GITHUB), "la valeur du jeton ne sort jamais");
      assert.ok(!serialise.includes(JETON_GITHUB.slice(-8)), "les 8 derniers caracteres ne sortent jamais");
    }
    // Le jeton ne part que dans l'en-tete d'autorisation, jamais dans l'URL.
    for (const appel of espion.appels) {
      assert.ok(!appel.url.includes(JETON_GITHUB), "le jeton n'apparait pas dans l'URL");
      assert.equal(appel.init?.headers?.Authorization, `Bearer ${JETON_GITHUB}`);
    }
  } finally {
    espion.retablir();
  }
});

test("GitHub : un jeton aux portees insuffisantes est refuse avant la sonde", async () => {
  const espion = executerAvecFetch((url) => {
    if (url === "https://api.github.com/user") {
      // Jeton classique sans repo ni public_repo : ecriture impossible.
      return reponse(200, { login: "philiusdev", name: null }, { "x-oauth-scopes": "read:org" });
    }
    throw new Error(`URL inattendue : ${url}`);
  });
  try {
    const resultat = await verifierJetonFournisseur("github", JETON_GITHUB, null);
    assert.ok("erreur" in resultat);
    assert.equal(resultat.status, 422);
    assert.match(resultat.erreur, /droits sur les dépôts/);
    const sonde = espion.appels.filter((appel) => appel.url.startsWith("https://api.github.com/user/repos"));
    assert.equal(sonde.length, 0, "aucun appel supplementaire n'est fait apres le refus");
  } finally {
    espion.retablir();
  }
});

test("GitHub : la sonde refuse (403) quand le jeton n'a pas les droits de depot", async () => {
  const espion = executerAvecFetch((url) => {
    if (url === "https://api.github.com/user") {
      // Jeton fin : pas d'en-tete x-oauth-scopes.
      return reponse(200, { login: "philiusdev", name: null });
    }
    if (url.startsWith("https://api.github.com/user/repos")) {
      return reponse(403, { message: "Resource not accessible by personal access token" });
    }
    throw new Error(`URL inattendue : ${url}`);
  });
  try {
    const resultat = await verifierJetonFournisseur("github", JETON_GITHUB, null);
    assert.ok("erreur" in resultat);
    assert.equal(resultat.status, 422);
    assert.match(resultat.erreur, /droits nécessaires/);
  } finally {
    espion.retablir();
  }
});

test("GitHub : jeton invalide (401) refuse net", async () => {
  const espion = executerAvecFetch(() => reponse(401, { message: "Bad credentials" }));
  try {
    const resultat = await verifierJetonFournisseur("github", JETON_GITHUB, null);
    assert.ok("erreur" in resultat);
    assert.equal(resultat.status, 422);
    assert.match(resultat.erreur, /GitHub refuse ce jeton/);
  } finally {
    espion.retablir();
  }
});

test("GitHub : limite de debit 429 propagee avec le delai annonce", async () => {
  const espion = executerAvecFetch(() => reponse(429, { message: "API rate limit exceeded" }, { "retry-after": "30" }));
  try {
    const resultat = await verifierJetonFournisseur("github", JETON_GITHUB, null);
    assert.ok("erreur" in resultat);
    assert.equal(resultat.status, 429);
    assert.equal(resultat.retryAfter, 30);
    assert.match(resultat.erreur, /429/);
    assert.equal(espion.appels.length, 1, "aucune reprise quand le delai annonce est long");
  } finally {
    espion.retablir();
  }
});

test("GitHub : un 429 court est repris une fois, puis aboutit", async () => {
  let premiere = true;
  const espion = executerAvecFetch((url) => {
    if (url === "https://api.github.com/user" && premiere) {
      premiere = false;
      return reponse(429, { message: "secondary rate limit" }, { "retry-after": "1" });
    }
    if (url === "https://api.github.com/user") {
      return reponse(200, { login: "philiusdev", name: null });
    }
    if (url.startsWith("https://api.github.com/user/repos")) {
      return reponse(200, []);
    }
    throw new Error(`URL inattendue : ${url}`);
  });
  try {
    const resultat = await verifierJetonFournisseur("github", JETON_GITHUB, null);
    assert.equal("erreur" in resultat, false);
    const identite = espion.appels.filter((appel) => appel.url === "https://api.github.com/user");
    assert.equal(identite.length, 2, "une seule reprise apres le 429 court");
  } finally {
    espion.retablir();
  }
});

test("Vercel : succes avec equipe verifiee et projets lisibles", async () => {
  const espion = executerAvecFetch((url) => {
    if (url === "https://api.vercel.com/v2/user") {
      return reponse(200, { user: { username: "philius", name: null } });
    }
    if (url === "https://api.vercel.com/v2/teams/team_abc") {
      return reponse(200, { id: "team_abc", slug: "atelier-mgs" });
    }
    if (url.startsWith("https://api.vercel.com/v9/projects")) {
      assert.ok(url.includes("teamId=team_abc"), "la sonde vise l'equipe renseignee");
      return reponse(200, { projects: [] });
    }
    throw new Error(`URL inattendue : ${url}`);
  });
  try {
    const resultat = await verifierJetonFournisseur("vercel", JETON_VERCEL, "team_abc");
    assert.equal("erreur" in resultat, false);
    if (!("erreur" in resultat)) {
      assert.equal(resultat.team_slug, "atelier-mgs");
      assert.equal(resultat.avertissement, null);
      assert.ok(!JSON.stringify(resultat).includes(JETON_VERCEL));
    }
  } finally {
    espion.retablir();
  }
});

test("Vercel : une equipe hors de portee du jeton est refusee", async () => {
  const espion = executerAvecFetch((url) => {
    if (url === "https://api.vercel.com/v2/user") {
      return reponse(200, { user: { username: "philius" } });
    }
    if (url === "https://api.vercel.com/v2/teams/team_autre") {
      return reponse(403, { error: { code: "forbidden" } });
    }
    throw new Error(`URL inattendue : ${url}`);
  });
  try {
    const resultat = await verifierJetonFournisseur("vercel", JETON_VERCEL, "team_autre");
    assert.ok("erreur" in resultat);
    assert.equal(resultat.status, 422);
    assert.match(resultat.erreur, /équipe indiquée/);
  } finally {
    espion.retablir();
  }
});

test("Vercel : limite 429 propagee avec le delai annonce", async () => {
  const espion = executerAvecFetch(() => reponse(429, { error: "rate_limited" }, { "retry-after": "45" }));
  try {
    const resultat = await verifierJetonFournisseur("vercel", JETON_VERCEL, null);
    assert.ok("erreur" in resultat);
    assert.equal(resultat.status, 429);
    assert.equal(resultat.retryAfter, 45);
  } finally {
    espion.retablir();
  }
});

test("aucun secret n'apparait dans les charges utiles publiques", () => {
  const precedent = process.env.MGS_COMPTES_FOURNISSEURS_CLE;
  process.env.MGS_COMPTES_FOURNISSEURS_CLE = randomBytes(32).toString("base64");
  try {
    // La colonne publique ne porte que l'apercu de 4 caracteres.
    assert.ok(!COLONNES_COMPTE_PUBLIC.split(",").includes("token_chiffre"));
    assert.ok(!COLONNES_COMPTE_PUBLIC.split(",").includes("token"));
    const apercu = apercuJeton(JETON_GITHUB);
    assert.ok(apercu.endsWith(JETON_GITHUB.slice(-4)));
    assert.ok(!apercu.includes(JETON_GITHUB.slice(-8)), "l'apercu ne contient pas 8 caracteres");
    // Le compte tel que renvoye par les routes (colonnes publiques + mine).
    const comptePublic = {
      id: "00000000-0000-0000-0000-000000000001",
      admin_email: "philiusdev@example.com",
      provider: "github",
      account_login: "philiusdev",
      account_name: null,
      team_id: null,
      team_slug: null,
      token_apercu: apercu,
      shared: false,
      connected_at: new Date().toISOString(),
      verified_at: new Date().toISOString(),
      updated_at: new Date().toISOString(),
      mine: true,
    };
    const charge = JSON.stringify({ compte: comptePublic });
    assert.ok(!charge.includes(JETON_GITHUB), "la charge publique ne contient pas la valeur");
    assert.ok(!charge.includes(JETON_GITHUB.slice(-8)), "la charge publique ne contient pas les 8 derniers caracteres");
  } finally {
    if (precedent === undefined) delete process.env.MGS_COMPTES_FOURNISSEURS_CLE;
    else process.env.MGS_COMPTES_FOURNISSEURS_CLE = precedent;
  }
});

test("le chiffrement fait un aller-retour exact et refuse les mauvaises cles", () => {
  const precedent = process.env.MGS_COMPTES_FOURNISSEURS_CLE;
  const cle = randomBytes(32).toString("base64");
  process.env.MGS_COMPTES_FOURNISSEURS_CLE = cle;
  try {
    const chiffre = chiffrerJeton(JETON_GITHUB);
    assert.notEqual(chiffre, JETON_GITHUB);
    assert.ok(!chiffre.includes(JETON_GITHUB));
    assert.equal(dechiffrerJeton(chiffre), JETON_GITHUB);
    process.env.MGS_COMPTES_FOURNISSEURS_CLE = randomBytes(32).toString("base64");
    assert.equal(dechiffrerJeton(chiffre), null, "une autre cle ne dechiffre pas");
  } finally {
    if (precedent === undefined) delete process.env.MGS_COMPTES_FOURNISSEURS_CLE;
    else process.env.MGS_COMPTES_FOURNISSEURS_CLE = precedent;
  }
});

test("le refus sans MGS_COMPTES_FOURNISSEURS_CLE est franc", () => {
  const precedent = process.env.MGS_COMPTES_FOURNISSEURS_CLE;
  try {
    delete process.env.MGS_COMPTES_FOURNISSEURS_CLE;
    assert.equal(chiffrementComptesDisponible(), false);
    assert.throws(() => chiffrerJeton(JETON_GITHUB), /chiffrement des comptes/);
    // La route relaie : le refus 503 nommant la variable manquante est rendu
    // par mgs-vps, qui seul detient la cle de chiffrement.
    assert.match(routesComptes, /proxyAdmin\(request, \{ chemin: CHEMIN/);
    assert.doesNotMatch(routesComptes, /chiffrerJeton|dechiffrerJeton/);
  } finally {
    if (precedent === undefined) delete process.env.MGS_COMPTES_FOURNISSEURS_CLE;
    else process.env.MGS_COMPTES_FOURNISSEURS_CLE = precedent;
  }
});

test("les roles insuffisants ne peuvent pas connecter ni lire (matrice de permissions)", () => {
  // development.edit : owner, administrator, developer.
  assert.equal(roleAutorisePermission("owner", "development.edit"), true);
  assert.equal(roleAutorisePermission("administrator", "development.edit"), true);
  assert.equal(roleAutorisePermission("developer", "development.edit"), true);
  assert.equal(roleAutorisePermission("read_only", "development.edit"), false);
  assert.equal(roleAutorisePermission("support", "development.edit"), false);
  assert.equal(roleAutorisePermission("accounting", "development.edit"), false);
  // development.view : owner, administrator, developer, read_only — pas support ni accounting.
  assert.equal(roleAutorisePermission("read_only", "development.view"), true);
  assert.equal(roleAutorisePermission("support", "development.view"), false);
  assert.equal(roleAutorisePermission("accounting", "development.view"), false);
  // Mode compte unique : owner uniquement.
  assert.equal(roleAutorisePermission("owner", "platform_admins.manage"), true);
  assert.equal(roleAutorisePermission("administrator", "platform_admins.manage"), false);
  assert.equal(roleAutorisePermission("developer", "platform_admins.manage"), false);
});

test("les routes comptes gardent leurs permissions et delèguent le step-up", () => {
  // Lecture pour read_only, ecritures pour development.edit uniquement.
  assert.match(routesComptes, /export async function GET\([\s\S]*?requirePlatformPermission\(request, "development\.view"\)/);
  for (const gestionnaire of ["POST", "PATCH", "DELETE"]) {
    const position = routesComptes.indexOf(`export async function ${gestionnaire}`);
    assert.notEqual(position, -1);
    const corps = routesComptes.slice(position);
    assert.match(corps, /requirePlatformPermission\(request, "development\.edit"\)/);
    assert.match(corps, /proxyAdmin\(request, \{[\s\S]{0,40}chemin: CHEMIN/);
  }
  // Reverification a la demande : lecture, relaiee au VPS qui applique la
  // limite fournisseur et journalise.
  assert.match(routeVerifier, /export async function POST/);
  assert.match(routeVerifier, /requirePlatformPermission\(request, "development\.view"\)/);
  assert.match(routeVerifier, /"\/v1\/admin\/development\/comptes\/verifier"/);
  // Mode compte unique : owner, puis code personnel et journal dans mgs-vps.
  assert.match(routeMode, /requirePlatformPermission\(request, "platform_admins\.manage"\)/);
  assert.match(routeMode, /"\/v1\/admin\/development\/comptes\/mode"/);
});

test("aucune route comptes ne touche aux colonnes ou cles chiffrees", () => {
  for (const [nom, source] of [
    ["comptes/route.ts", routesComptes],
    ["comptes/verifier/route.ts", routeVerifier],
    ["comptes/mode/route.ts", routeMode],
  ]) {
    // Le chiffrement et le dechiffrement vivent uniquement dans mgs-vps.
    assert.ok(!source.includes("dechiffrerJeton"), `${nom} ne dechiffre pas directement`);
    assert.ok(!source.includes("chiffrerJeton"), `${nom} ne chiffre pas directement`);
    assert.ok(!source.includes("token_chiffre"), `${nom} ne lit pas le bloc chiffre`);
    assert.ok(!source.includes("getAdminClient"), `${nom} ne touche pas Supabase`);
  }
});

test("les echecs de connexion sont journalises par le VPS, jamais par la console", () => {
  // La console ne lit pas le corps et ne journalise pas le jeton : elle relaie.
  // Le journal `compte_fournisseur_refuse` / `compte_fournisseur_connecte` et
  // l'en-tete Retry-After sont prouves par les tests de mgs-vps.
  assert.doesNotMatch(routesComptes, /journaliserAction|console\.log|token_chiffre/);
  assert.match(routesComptes, /proxyAdmin\(/);
});

test("l'interface ne propose jamais d'afficher le jeton", () => {
  assert.ok(!/>\s*Afficher\s*</.test(ui), "aucun bouton Afficher");
  assert.ok(!/Afficher le jeton/i.test(ui));
  assert.match(ui, /type="password"/);
  assert.match(ui, /autoComplete="off"/);
  assert.match(ui, /Remplacer le jeton/);
  assert.match(ui, /Vérifier maintenant/);
  assert.match(ui, /Vérifié le/);
  assert.match(ui, /Enregistré le/);
  assert.match(ui, /Aucun jeton enregistré/);
  // Le menu avatar mene bien a la page profil avec les fournisseurs.
  assert.match(menuCompte, /Profil et comptes connectés/);
  assert.match(menuCompte, /ParametresComptesPersonnels/);
});

test("retry-after est lu en secondes ou en date HTTP, borne a une heure", () => {
  const reponseSecondes = new Response("", { status: 429, headers: { "retry-after": "90" } });
  assert.equal(retryApresSecondes(reponseSecondes), 90);
  const reponseCappee = new Response("", { status: 429, headers: { "retry-after": "99999" } });
  assert.equal(retryApresSecondes(reponseCappee), 3600);
  const sansEntete = new Response("", { status: 429 });
  assert.equal(retryApresSecondes(sansEntete), null);
  const invalide = new Response("", { status: 429, headers: { "retry-after": "pas-un-delai" } });
  assert.equal(retryApresSecondes(invalide), null);
});
