import assert from "node:assert/strict";
import { existsSync, readFileSync } from "node:fs";
import test from "node:test";

process.env.MGS_API_URL = "https://api.test";

const { URL_ESPACE_CLIENT_VITRINE, aiguillageDepuisMe, analyserMe, refusSecondFacteurMe } =
  await import("../lib/classification-session.ts");
const { lireMeMgs } = await import("../lib/mgs-api/me.ts");

function lire(chemin) {
  return readFileSync(new URL(`../${chemin}`, import.meta.url), "utf8");
}

function existe(chemin) {
  return existsSync(new URL(`../${chemin}`, import.meta.url));
}

const ME_VALIDE = {
  utilisateur: {
    id: "u-1",
    email: "cliente@example.com",
    nom: "Awa Diallo",
    emailVerifie: true,
    image: null,
  },
  profil: { prenom: "Awa", nom: "Diallo", telephone: null },
  memberships: [
    { tenantId: "t-1", slug: "royal-shop", nom: "Royal Shop", role: "membre" },
  ],
  administrateurPlateforme: false,
};

/* ------------------------------------------------------------------ */
/* Classification conservee : lecture de /v1/me et aiguillage          */
/* ------------------------------------------------------------------ */

test("analyserMe relit la forme reelle de GET /v1/me", () => {
  const me = analyserMe(ME_VALIDE);
  assert.equal(me?.utilisateur.email, "cliente@example.com");
  assert.equal(me?.utilisateur.emailVerifie, true);
  assert.equal(me?.profil?.prenom, "Awa");
  assert.deepEqual(me?.memberships, [
    { tenantId: "t-1", slug: "royal-shop", nom: "Royal Shop", role: "membre" },
  ]);
  assert.equal(me?.administrateurPlateforme, false);
  // Aucun champ TOTP expose aujourd'hui : non indique, jamais invente.
  assert.equal(me?.totpActif, null);
  assert.equal(me?.rolePlateforme, null);
});

test("analyserMe refuse un corps sans utilisateur exploitable", () => {
  assert.equal(analyserMe(null), null);
  assert.equal(analyserMe({}), null);
  assert.equal(analyserMe({ utilisateur: { email: "a@b.c" } }), null);
  assert.equal(analyserMe({ utilisateur: { id: "u" } }), null);
});

test("analyserMe lit le TOTP et le role plateforme sous leurs noms connus, seulement s'ils existent", () => {
  const avecDeuxFacteurs = analyserMe({
    ...ME_VALIDE,
    utilisateur: { ...ME_VALIDE.utilisateur, twoFactorEnabled: true },
  });
  assert.equal(avecDeuxFacteurs?.totpActif, true);

  const avecTotpSnake = analyserMe({ ...ME_VALIDE, totp_active: false });
  assert.equal(avecTotpSnake?.totpActif, false);

  const avecRole = analyserMe({ ...ME_VALIDE, rolePlateforme: "administrator" });
  assert.equal(avecRole?.rolePlateforme, "administrator");
});

test("aiguillageDepuisMe distingue plateforme, membre et anonyme", () => {
  assert.equal(aiguillageDepuisMe(null), "anonyme");
  assert.equal(aiguillageDepuisMe(analyserMe(ME_VALIDE)), "membre");

  const plateforme = analyserMe({ ...ME_VALIDE, administrateurPlateforme: true });
  assert.equal(aiguillageDepuisMe(plateforme), "plateforme");

  // Un role plateforme explicite aiguille vers la classification meme
  // sans second facteur encore actif.
  const plateformeSansTotp = analyserMe({ ...ME_VALIDE, rolePlateforme: "owner" });
  assert.equal(aiguillageDepuisMe(plateformeSansTotp), "plateforme");
});

test("refusSecondFacteurMe ne reconnait que le 403 DOUBLE_AUTHENTIFICATION_REQUISE", () => {
  assert.equal(
    refusSecondFacteurMe({
      ok: false,
      status: 403,
      message: "Second facteur requis.",
      code: "DOUBLE_AUTHENTIFICATION_REQUISE",
    }),
    true,
  );
  assert.equal(
    refusSecondFacteurMe({ ok: false, status: 403, message: "Refuse.", code: "AUTRE_CODE" }),
    false,
  );
  assert.equal(
    refusSecondFacteurMe({ ok: false, status: 403, message: "Refuse.", code: null }),
    false,
  );
  assert.equal(
    refusSecondFacteurMe({
      ok: false,
      status: 401,
      message: "Non authentifie.",
      code: "DOUBLE_AUTHENTIFICATION_REQUISE",
    }),
    false,
  );
  assert.equal(
    refusSecondFacteurMe({ ok: false, status: 503, message: "Indisponible.", code: null }),
    false,
  );
  assert.equal(
    refusSecondFacteurMe({ ok: true, me: analyserMe(ME_VALIDE), corps: ME_VALIDE }),
    false,
  );
});

test("l'espace client de la console pointe vers la vitrine, seul lieu de l'espace client", () => {
  assert.equal(URL_ESPACE_CLIENT_VITRINE, "https://mindgraphix.com/espace-client");
});

/* ------------------------------------------------------------------ */
/* Lecture de session non destructive                                  */
/* ------------------------------------------------------------------ */

function remplacerFetch(implementation) {
  const original = globalThis.fetch;
  globalThis.fetch = implementation;
  return () => {
    globalThis.fetch = original;
  };
}

test("lireMeMgs relaie les en-tetes de session et conserve le refus mgs", async () => {
  const appels = [];
  const restaurer = remplacerFetch(async (url, init) => {
    appels.push({ url: String(url), cookie: init.headers.get("cookie") });
    return Response.json(
      { error: { code: "NON_AUTHENTIFIE", message: "Une session valide est requise." } },
      { status: 401 },
    );
  });
  try {
    const entetes = new Headers({ cookie: "mgs.session_token=jeton-session" });
    const lecture = await lireMeMgs(entetes);
    assert.equal(lecture.ok, false);
    assert.equal(lecture.status, 401);
    assert.equal(lecture.message, "Une session valide est requise.");
    assert.equal(lecture.code, "NON_AUTHENTIFIE");
    assert.deepEqual(appels, [
      { url: "https://api.test/v1/me", cookie: "mgs.session_token=jeton-session" },
    ]);
  } finally {
    restaurer();
  }
});

test("lireMeMgs lit un membre valide et devient 503 si l'API est injoignable", async () => {
  const restaurerOk = remplacerFetch(async () => Response.json(ME_VALIDE));
  try {
    const lecture = await lireMeMgs(new Headers({ cookie: "mgs.session_token=jeton" }));
    assert.equal(lecture.ok, true);
    if (lecture.ok) {
      assert.equal(lecture.me.utilisateur.email, "cliente@example.com");
      assert.equal(aiguillageDepuisMe(lecture.me), "membre");
    }
  } finally {
    restaurerOk();
  }

  const restaurerPanne = remplacerFetch(async () => {
    throw new Error("reseau coupe");
  });
  try {
    const lecture = await lireMeMgs(new Headers());
    assert.equal(lecture.ok, false);
    if (!lecture.ok) {
      assert.equal(lecture.status, 503);
      assert.equal(lecture.code, null);
    }
  } finally {
    restaurerPanne();
  }
});

test("lireMeMgs expose le code mgs du refus second facteur", async () => {
  const restaurer = remplacerFetch(async () =>
    Response.json(
      {
        error: {
          code: "DOUBLE_AUTHENTIFICATION_REQUISE",
          message: "Second facteur requis.",
        },
      },
      { status: 403 },
    ),
  );
  try {
    const lecture = await lireMeMgs(new Headers({ cookie: "mgs.session_token=jeton-session" }));
    assert.equal(lecture.ok, false);
    if (!lecture.ok) {
      assert.equal(lecture.status, 403);
      assert.equal(lecture.code, "DOUBLE_AUTHENTIFICATION_REQUISE");
    }
    assert.equal(refusSecondFacteurMe(lecture), true);
  } finally {
    restaurer();
  }
});

/* ------------------------------------------------------------------ */
/* Retrait de l'espace client de la console                            */
/* ------------------------------------------------------------------ */

const ANCIENS_FICHIERS_ESPACE_CLIENT = [
  "components/espace-client/mon-espace.tsx",
  "components/espace-client/mon-espace.module.css",
  "components/espace-client/connexion-espace-client.tsx",
  "lib/espace-client-affichage.ts",
  "lib/mgs-api/espace-client.ts",
  "app/api/espace-client/session/route.ts",
  "app/api/espace-client/connexion/route.ts",
  "app/api/espace-client/sites/route.ts",
  "app/api/espace-client/achats/route.ts",
  "app/api/espace-client/agency/route.ts",
  "app/api/espace-client/demandes/route.ts",
  "app/api/espace-client/demandes/[id]/route.ts",
  "app/api/espace-client/demandes/[id]/messages/route.ts",
];

test("aucune route ni aucun ecran d'espace client ne subsiste dans la console", () => {
  assert.equal(existe("app/api/espace-client"), false);
  assert.equal(existe("components/espace-client"), false);
  for (const chemin of ANCIENS_FICHIERS_ESPACE_CLIENT) {
    assert.equal(existe(chemin), false, chemin);
  }
  // La lecture de session et la deconnexion du tableau de bord restent :
  // elles servent encore a la classification, pas a un ecran client.
  assert.equal(existe("lib/mgs-api/me.ts"), true);
  assert.equal(existe("lib/classification-session.ts"), true);
  assert.equal(existe("app/api/admin/deconnexion/route.ts"), true);
});

test("la page de connexion ne porte plus la carte espace client, le formulaire administrateur reste", () => {
  const page = lire("app/connexion/page.tsx");
  assert.match(page, /<AdminLoginForm \/>/);
  assert.doesNotMatch(page, /ConnexionEspaceClient/);
  assert.doesNotMatch(page, /Espace client/);
  assert.doesNotMatch(page, /titre-espace-client/);
  assert.doesNotMatch(page, /\/api\/espace-client\//);
});

test("la racine lit /v1/me avant la classification admin et redirige un membre vers la vitrine", () => {
  const page = lire("app/(console)/page.tsx");
  // Ordre d'execution dans Page : lecture membre d'abord, classification
  // admin seulement apres coup, si l'aiguillage dit « plateforme ».
  const corpsPage = page.slice(page.indexOf("export default async function Page"));
  const lectureMe = corpsPage.indexOf("membreConnecte()");
  const classification = corpsPage.indexOf("adminConnecte()");
  assert.ok(lectureMe >= 0 && classification > lectureMe, "/v1/me doit etre lu en premier");
  assert.ok(page.includes("lireMeMgs("));
  assert.match(page, /from "@\/lib\/mgs-api\/me"/);
  assert.match(page, /aiguillageDepuisMe\(me\) === "plateforme"/);
  assert.match(page, /<AdminDashboard debutSessionMs=\{admin\.debutSessionMs\} \/>/);
  assert.match(page, /redirect\(URL_ESPACE_CLIENT_VITRINE\)/);
  assert.match(page, /redirect\("\/connexion"\)/);
  assert.doesNotMatch(page, /MonEspaceClient/);
});

test("termine echange d'abord sans classification, redirige un membre vers la vitrine, puis classe un administrateur", () => {
  const termine = lire("app/connexion/termine/page.tsx");
  const echange = termine.indexOf('"/api/connexion/session"');
  const classification = termine.indexOf('"/api/admin/session"');
  assert.ok(echange >= 0 && classification > echange);
  assert.match(termine, /aiguillageDepuisMe\(analyserMe\(corps\.me\)\)/);
  // Avec `aiguillage: "plateforme"` et `me: null` (refus second facteur),
  // la page ne relit pas `corps.me` : elle prend l'aiguillage explicite et
  // enchaine sur la classification historique sans jeton.
  assert.match(
    termine,
    /corps\.aiguillage === "plateforme" \|\| corps\.aiguillage === "membre"\s*\? corps\.aiguillage\s*: aiguillageDepuisMe\(analyserMe\(corps\.me\)\)/,
  );
  assert.match(
    termine,
    /aiguillage === "membre"\) \{\s*\/\/ L'espace client se vit sur la vitrine, jamais dans la console\.\s*window\.location\.replace\(URL_ESPACE_CLIENT_VITRINE\)/,
  );
  assert.doesNotMatch(termine, /\/api\/espace-client\//);
  // Le flux admin historique reste en place apres l'aiguillage.
  assert.match(termine, /requires_totp === true/);
  assert.match(termine, /requires_enrollment === true/);
  assert.match(termine, /AdminLoginTotp/);
});

test("l'echange de connexion classe sans jamais confronter la classification admin destructive", () => {
  const source = lire("app/api/connexion/session/route.ts");
  assert.match(source, /magic-link\/verify/);
  assert.match(source, /lireMeMgs\(entetes\)/);
  assert.match(source, /aiguillageDepuisMe\(lecture\.me\)/);
  assert.doesNotMatch(source, /verifierSessionAdministrateur\(/);
  assert.doesNotMatch(source, /appelMgs\("\/v1\/admin/);
});

test("l'echange aiguille le refus second facteur vers la classification admin avant le 401 generique, cookies conserves", () => {
  const source = lire("app/api/connexion/session/route.ts");
  const recopie = source.indexOf("recopierCookies(verification.headers, entetesReponse)");
  const branche = source.indexOf("refusSecondFacteurMe(lecture)");
  const generique = source.indexOf("if (!lecture.ok)");
  assert.ok(recopie >= 0 && branche > recopie, "les cookies sont recopies avant la branche");
  assert.ok(generique > branche, "la branche second facteur precede le retour generique 401/503");
  assert.match(
    source,
    /refusSecondFacteurMe\(lecture\)\) \{\s*return NextResponse\.json\(\s*\{ ok: true, me: null, aiguillage: "plateforme" \},\s*\{ headers: entetesReponse \},\s*\);/,
  );
  // Les autres echecs gardent le retour generique existant.
  assert.match(source, /status: lecture\.status === 503 \? 503 : 401/);
});
