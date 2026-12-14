import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";

process.env.MGS_API_URL = "https://api.test";

const { verifierSessionAdministrateur } = await import("../lib/mgs-api/admin-auth.ts");

function lire(chemin) {
  return readFileSync(new URL(`../${chemin}`, import.meta.url), "utf8");
}

function remplacerFetch(implementation) {
  const original = globalThis.fetch;
  globalThis.fetch = implementation;
  return () => {
    globalThis.fetch = original;
  };
}

const ADMIN = { email: "Admin@Example.com", role: "owner" };

async function verifierAvecCorps(corps, statut = 200) {
  const restaurer = remplacerFetch(async () => Response.json(corps, { status: statut }));
  try {
    return await verifierSessionAdministrateur(
      new Headers({ cookie: "mgs.session_token=jeton-session" }),
    );
  } finally {
    restaurer();
  }
}

/* ------------------------------------------------------------------ */
/* Garde d'administration : le second facteur precede la branche ok    */
/* ------------------------------------------------------------------ */

test("verifierSessionAdministrateur refuse un enrolement requis meme avec administrateur", async () => {
  const resultat = await verifierAvecCorps({
    ok: true,
    administrateur: ADMIN,
    requires_enrollment: true,
  });
  assert.equal(resultat.ok, false);
  if (!resultat.ok) {
    assert.equal(resultat.status, 403);
    assert.equal(resultat.code, "DOUBLE_AUTHENTIFICATION_REQUISE");
    assert.match(resultat.message, /doit etre active/);
  }
});

test("verifierSessionAdministrateur refuse un challenge TOTP requis meme avec administrateur", async () => {
  const resultat = await verifierAvecCorps({
    ok: true,
    administrateur: ADMIN,
    requires_totp: true,
  });
  assert.equal(resultat.ok, false);
  if (!resultat.ok) {
    assert.equal(resultat.status, 403);
    assert.equal(resultat.code, "DOUBLE_AUTHENTIFICATION_REQUISE");
    assert.match(resultat.message, /doit etre valide/);
  }
});

test("verifierSessionAdministrateur accepte une session administrateur normale inchangee", async () => {
  const resultat = await verifierAvecCorps({ ok: true, administrateur: ADMIN });
  assert.deepEqual(resultat, { ok: true, email: "admin@example.com", role: "owner" });
});

test("verifierSessionAdministrateur conserve le refus sans administrateur", async () => {
  const resultat = await verifierAvecCorps(
    { error: { code: "NON_AUTHENTIFIE", message: "Une session valide est requise." } },
    401,
  );
  assert.equal(resultat.ok, false);
  if (!resultat.ok) {
    assert.equal(resultat.status, 401);
    assert.equal(resultat.code, "NON_AUTHENTIFIE");
    assert.equal(resultat.message, "Une session valide est requise.");
  }
});

test("verifierSessionAdministrateur lit les freres plats code/message quand error est une chaine", async () => {
  const resultat = await verifierAvecCorps(
    { error: "Refus.", code: "NON_AUTHENTIFIE", message: "Une session valide est requise." },
    401,
  );
  assert.equal(resultat.ok, false);
  if (!resultat.ok) {
    assert.equal(resultat.status, 401);
    assert.equal(resultat.code, "NON_AUTHENTIFIE");
    assert.equal(resultat.message, "Une session valide est requise.");
  }
});

test("le test des drapeaux TOTP precede la branche ok:true dans le helper", () => {
  const source = lire("lib/mgs-api/admin-auth.ts");
  const drapeaux = source.indexOf("corps?.requires_totp === true || corps?.requires_enrollment === true");
  const brancheOk = source.indexOf("if (reponse.ok && corps?.ok === true && corps.administrateur)");
  assert.ok(drapeaux >= 0 && brancheOk > drapeaux, "les drapeaux doivent etre testes avant ok:true");
});

/* ------------------------------------------------------------------ */
/* Route session de la console et deconnexion                          */
/* ------------------------------------------------------------------ */

test("la route session ne pose le cookie d'activite que sans challenge ni enrolement", () => {
  const source = lire("app/api/admin/session/route.ts");
  assert.match(
    source,
    /emailAdministrateur &&[\s\S]*?corps\.requires_totp !== true &&[\s\S]*?corps\.requires_enrollment !== true/,
  );
  assert.match(source, /reponse\.cookies\.set\(NOM_COOKIE_ACTIVITE, valeur, optionsCookieActivite\(\)\)/);
  // Sans preuve d'activite posee (valeur null), la route repond 503 explicite
  // au lieu d'un ok sans cookie qui bouclerait login vers session-expiree.
  assert.match(source, /if \(!valeur\) \{[\s\S]*?status: 503/);
});

test("la deconnexion supprime explicitement le cookie d'activite de la console", () => {
  const source = lire("app/api/admin/deconnexion/route.ts");
  assert.match(source, /NOM_COOKIE_ACTIVITE/);
  assert.match(source, /reponse\.cookies\.delete\(NOM_COOKIE_ACTIVITE\)/);
  assert.match(source, /Clear-Site-Data/);
});

/* ------------------------------------------------------------------ */
/* Racine muette : motifs propages au formulaire de connexion          */
/* ------------------------------------------------------------------ */

test("la racine propage le refus second facteur et l'activite refusee", () => {
  const page = lire("app/(console)/page.tsx");
  assert.match(page, /refusSecondFacteurMe\(lecture\)/);
  assert.match(page, /redirect\("\/connexion\?erreur=second-facteur-requis"\)/);
  assert.match(page, /redirect\(admin\.activiteRefusee \? "\/connexion\?erreur=session-expiree" : "\/connexion"\)/);
  assert.match(page, /activiteRecente\(activite, resultat\.email\)/);
  // Panne amont : un 503 de /v1/me porte le motif service-indisponible au lieu
  // d'un formulaire vierge, apres le refus second facteur (403) qui prime.
  assert.match(page, /if \(!lecture\.ok && lecture\.status === 503\) \{\s+redirect\("\/connexion\?erreur=service-indisponible"\)/);
});

test("le relais TOTP applique la garde d'origine sur les methodes mutantes", () => {
  const source = lire("app/api/auth/[...chemin]/route.ts");
  assert.match(source, /verifierOrigineMutation\(request\)/);
  assert.match(source, /if \(!origine\.autorise\) return reponseOrigineRefusee\(origine\.motif\);/);
  // Le refus precede l'appel amont : une mutation refusee ne part jamais.
  assert.ok(
    source.indexOf("verifierOrigineMutation(request)") < source.indexOf("appelMgs("),
    "la garde d'origine doit preceder l'appel a mgs",
  );
});

test("le formulaire affiche les deux nouveaux motifs de la racine", () => {
  const formulaire = lire("components/admin-login-form.tsx");
  assert.match(formulaire, /"second-facteur-requis":/);
  assert.match(formulaire, /code de vérification doit encore être saisi/);
  assert.match(formulaire, /"session-expiree":/);
  assert.match(formulaire, /session a expiré/);
  assert.match(formulaire, /"service-indisponible":/);
  assert.match(formulaire, /service de connexion est momentanément indisponible/);
});

/* ------------------------------------------------------------------ */
/* Mineurs du meme perimetre                                           */
/* ------------------------------------------------------------------ */

test("l'echec d'enrolement rend un etat erreur explicite avec reprise de l'enable", () => {
  const source = lire("components/admin-login-totp.tsx");
  assert.match(source, /mode === "enrollment" && !enrolement/);
  assert.match(source, /relancerEnrolement/);
  assert.match(source, /tentativeEnrolement/);
  assert.match(source, /Réessayer/);
  assert.match(source, /\/api\/auth\/two-factor\/enable/);
});

test("une ecriture reussie du dashboard met a jour l'horloge d'activite cliente", () => {
  const source = lire("components/admin-dashboard.tsx");
  const debutEcrire = source.indexOf("const ecrire = useCallback(");
  const horloge = source.indexOf("setDerniereActiviteMs(Date.now())", debutEcrire);
  const relecture = source.indexOf("const rafraichie = await lire(sections)", debutEcrire);
  assert.ok(debutEcrire >= 0 && horloge > debutEcrire && relecture > horloge);
});

test("le docblock de classification decrit le role brut et l'aiguillage enrolement", () => {
  const source = lire("lib/classification-session.ts");
  assert.doesNotMatch(source, /traite donc comme membre/);
  assert.match(source, /rolePlateforme` expose le role plateforme brut/);
  assert.match(source, /l'aiguillage dit « plateforme »/);
});
