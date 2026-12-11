import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";

process.env.MGS_API_URL = "https://api.test";

const affichage = await import("../lib/espace-client-affichage.ts");
const { lireMeMgs } = await import("../lib/mgs-api/me.ts");

const {
  aiguillageDepuisMe,
  analyserMe,
  coteMessage,
  formaterMontantAchat,
  libelleAuteurMessage,
  libelleRoleEspace,
  libelleStatutAchat,
  libelleStatutDemande,
  libelleStatutTicket,
  lienAdministrationSite,
  lienHttpsSite,
  rolePeutAdministrer,
} = affichage;

function lire(chemin) {
  return readFileSync(new URL(`../${chemin}`, import.meta.url), "utf8");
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
/* Lecture de /v1/me et aiguillage                                     */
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

/* ------------------------------------------------------------------ */
/* Roles, liens, libelles                                              */
/* ------------------------------------------------------------------ */

test("seuls proprietaire et administrateur reconnus peuvent administrer", () => {
  for (const role of ["proprietaire", "owner", "admin", "administrator", "Administrateur"]) {
    assert.equal(rolePeutAdministrer(role), true, role);
  }
  for (const role of ["membre", "customer", "client", "support", "", null, undefined, 42]) {
    assert.equal(rolePeutAdministrer(role), false, String(role));
  }
  assert.equal(libelleRoleEspace("proprietaire"), "Propriétaire");
  assert.equal(libelleRoleEspace("owner"), "Propriétaire");
  assert.equal(libelleRoleEspace("admin"), "Administrateur");
  assert.equal(libelleRoleEspace("membre"), "Membre");
  assert.equal(libelleRoleEspace("rôle-inconnu"), "Membre");
});

test("un lien de site exige une vraie adresse HTTPS, jamais .invalid ni HTTP", () => {
  assert.equal(lienHttpsSite("https://boutique.example.com"), "https://boutique.example.com/");
  assert.equal(lienHttpsSite("https://boutique.example.com/fr"), "https://boutique.example.com/fr");
  assert.equal(lienHttpsSite("http://boutique.example.com"), null);
  assert.equal(lienHttpsSite("https://boutique.invalid"), null);
  assert.equal(lienHttpsSite("https://plateforme.invalid/admin"), null);
  assert.equal(lienHttpsSite("javascript:alert(1)"), null);
  assert.equal(lienHttpsSite("//boutique.example.com"), null);
  assert.equal(lienHttpsSite("/admin"), null);
  assert.equal(lienHttpsSite("https://user:pass@boutique.example.com"), null);
  assert.equal(lienHttpsSite(""), null);
  assert.equal(lienHttpsSite(null), null);
  assert.equal(lienHttpsSite(undefined), null);

  assert.equal(
    lienAdministrationSite(lienHttpsSite("https://boutique.example.com/")),
    "https://boutique.example.com/admin",
  );
  assert.equal(lienAdministrationSite(null), null);
});

test("les libelles de statut ne montrent jamais le code brut", () => {
  assert.equal(libelleStatutDemande("en_attente_client"), "En attente de votre réponse");
  assert.equal(libelleStatutDemande("nouvelle"), "En attente de devis");
  assert.equal(libelleStatutDemande("code-inconnu"), "Demande en traitement");
  assert.equal(libelleStatutDemande(null), "Demande en traitement");

  assert.equal(libelleStatutTicket("ouvert"), "Ouvert");
  assert.equal(libelleStatutTicket("resolu"), "Résolu");
  assert.equal(libelleStatutTicket("inconnu"), "Demande en traitement");

  assert.equal(libelleStatutAchat("livree"), "Livrée");
  assert.equal(libelleStatutAchat("confirmee"), "Confirmée");
  assert.equal(libelleStatutAchat("inconnu"), "Statut mis à jour");
});

test("le montant d'achat suit le format vitrine : unite, XOF lu FCFA", () => {
  // Le separateur de milliers fr-FR est une espace fine insecable : on
  // normalise avant de comparer le reste de la chaine.
  const normalise = (valeur) => valeur.replace(/ /g, " ");
  assert.equal(normalise(formaterMontantAchat(25000, "XOF")), "25 000 FCFA");
  assert.equal(normalise(formaterMontantAchat(1500, "EUR")), "1 500 EUR");
  assert.equal(formaterMontantAchat(0, "XOF"), "0 FCFA");
  assert.equal(formaterMontantAchat("25000", "XOF"), "—");
  assert.equal(formaterMontantAchat(null), "—");
});

test("l'auteur d'un message du fil ne montre jamais un code interne", () => {
  assert.equal(coteMessage("client"), "client");
  assert.equal(coteMessage("agent"), "agence");
  assert.equal(libelleAuteurMessage("client", "client"), "Vous");
  assert.equal(libelleAuteurMessage("agent", "agence"), "L’agence");
  assert.equal(libelleAuteurMessage("", "agence"), "L’agence");
  assert.equal(libelleAuteurMessage("MindGraphix Solution", "agence"), "MindGraphix Solution");
});

/* ------------------------------------------------------------------ */
/* Relais garde : session d'abord, statuts mgs conserves               */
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
    if (!lecture.ok) assert.equal(lecture.status, 503);
  } finally {
    restaurerPanne();
  }
});

/* ------------------------------------------------------------------ */
/* Sources des routes et des ecrans                                    */
/* ------------------------------------------------------------------ */

const ROUTES_ESPACE_CLIENT = [
  "app/api/espace-client/session/route.ts",
  "app/api/espace-client/connexion/route.ts",
  "app/api/espace-client/sites/route.ts",
  "app/api/espace-client/achats/route.ts",
  "app/api/espace-client/agency/route.ts",
  "app/api/espace-client/demandes/route.ts",
  "app/api/espace-client/demandes/[id]/route.ts",
  "app/api/espace-client/demandes/[id]/messages/route.ts",
];

test("chaque route espace client relaie l'endpoint me correspondant, apres la garde", () => {
  const attendus = {
    "app/api/espace-client/sites/route.ts": "/v1/me/sites",
    "app/api/espace-client/agency/route.ts": "/v1/me/agency",
    "app/api/espace-client/demandes/route.ts": "/v1/me/demandes",
    "app/api/espace-client/demandes/[id]/route.ts": "/v1/me/demandes/",
    "app/api/espace-client/demandes/[id]/messages/route.ts": "/v1/me/demandes/",
    "app/api/espace-client/achats/route.ts": "/v1/me/achats",
  };
  for (const [chemin, endpoint] of Object.entries(attendus)) {
    const source = lire(chemin);
    assert.match(source, /relayerEspaceClient/, chemin);
    assert.ok(source.includes(endpoint), `${chemin} doit relayer ${endpoint}`);
  }

  const session = lire("app/api/espace-client/session/route.ts");
  assert.match(session, /relayerEspaceClient\(request, \{ chemin: "\/v1\/me" \}\)/);
  assert.match(session, /magic-link\/verify/);
  assert.match(session, /lireMeMgs\(entetes\)/);
  assert.match(session, /aiguillageDepuisMe\(lecture\.me\)/);
  // L'echange client ne confronte jamais la classification admin destructive.
  assert.doesNotMatch(session, /verifierSessionAdministrateur\(/);
  assert.doesNotMatch(session, /appelMgs\("\/v1\/admin/);
});

test("aucune route espace client ne lit un identifiant de compte dans le corps ou la query", () => {
  for (const chemin of ROUTES_ESPACE_CLIENT) {
    const source = lire(chemin);
    assert.doesNotMatch(source, /user_id|userId/, chemin);
  }
});

test("le relais garde la session avant l'appel demande et ne relaie aucun corps brut par defaut", () => {
  const relais = lire("lib/mgs-api/espace-client.ts");
  const debut = relais.indexOf("export async function relayerEspaceClient");
  assert.ok(debut >= 0);
  const corps = relais.slice(debut);
  const garde = corps.indexOf("gardeEspaceClient(request)");
  const appel = corps.indexOf("appelMgs(`${options.chemin}");
  assert.ok(garde >= 0 && appel > garde, "la garde doit preceder l'appel demande");
  assert.match(relais, /lireMeMgs\(entetesRelayes\(request\.headers\)\)/);
  assert.doesNotMatch(relais, /request\.text\(\)/);
});

test("la creation de lien client passe par POST /v1/auth/lien avec retour /connexion/termine", () => {
  const source = lire("app/api/espace-client/connexion/route.ts");
  assert.ok(source.includes('"/v1/auth/lien"'));
  assert.match(source, /mode: "connexion"/);
  assert.match(source, /\/connexion\/termine/);
  assert.match(source, /new URL\(request\.url\)\.origin/);
});

test("les messages reconstruisent un corps { message } borne a 2000 caracteres, sans champ libre", () => {
  const source = lire("app/api/espace-client/demandes/[id]/messages/route.ts");
  assert.match(source, /MESSAGE_DEMANDE_MAX/);
  assert.match(source, /corps: JSON\.stringify\(\{ message: parsed\.data\.message \}\)/);
  assert.ok(source.includes("/messages"));
});

test("la creation de demande reconstruit les seuls champs metier et relaie l'endpoint session", () => {
  const source = lire("app/api/espace-client/demandes/route.ts");
  assert.ok(source.includes('"/v1/me/agency/requests"'));
  for (const champ of ["objet", "description", "service_id", "requester_phone"]) {
    assert.ok(source.includes(champ), `champ ${champ} attendu`);
  }
  assert.doesNotMatch(source, /requester_email|requester_user_id|requester_name/);
});

test("les achats reconstruisent une query blanche bornee avant le relais", () => {
  const source = lire("app/api/espace-client/achats/route.ts");
  for (const cle of ["recherche", "boutique", "statut", "depuis", "jusqua", "page"]) {
    assert.ok(source.includes(`"${cle}"`) || source.includes(`'${cle}'`) || source.includes(cle), cle);
  }
  assert.match(source, /params\.set\("page"/);
});

/* ------------------------------------------------------------------ */
/* Aiguillage racine, termine et connexion                             */
/* ------------------------------------------------------------------ */

test("la racine lit /v1/me avant toute classification admin et aiguille les trois cas", () => {
  const page = lire("app/page.tsx");
  // Ordre d'execution dans Page : lecture membre d'abord, classification
  // admin seulement apres coup, si l'aiguillage dit « plateforme ».
  const corpsPage = page.slice(page.indexOf("export default async function Page"));
  const lectureMe = corpsPage.indexOf("membreConnecte()");
  const classification = corpsPage.indexOf("adminConnecte()");
  assert.ok(lectureMe >= 0 && classification > lectureMe, "/v1/me doit etre lu en premier");
  assert.ok(page.includes("lireMeMgs("));
  assert.match(page, /aiguillageDepuisMe\(me\) === "plateforme"/);
  assert.match(page, /<AdminDashboard \/>/);
  assert.match(page, /<MonEspaceClient me=\{me\} \/>/);
  assert.match(page, /redirect\("\/connexion"\)/);
});

test("termine echange d'abord sans classification, puis classe seulement si plateforme", () => {
  const termine = lire("app/connexion/termine/page.tsx");
  const echange = termine.indexOf('"/api/espace-client/session"');
  const classification = termine.indexOf('"/api/admin/session"');
  assert.ok(echange >= 0 && classification > echange);
  assert.match(termine, /aiguillageDepuisMe\(analyserMe\(corps\.me\)\)/);
  // Le flux admin historique reste en place apres l'aiguillage.
  assert.match(termine, /requires_totp === true/);
  assert.match(termine, /requires_enrollment === true/);
  assert.match(termine, /AdminLoginTotp/);
});

test("la page de connexion garde le formulaire admin et ajoute l'acces espace client", () => {
  const page = lire("app/connexion/page.tsx");
  assert.match(page, /<AdminLoginForm \/>/);
  assert.match(page, /<ConnexionEspaceClient \/>/);
  assert.match(page, /Espace client/);

  const formulaire = lire("components/espace-client/connexion-espace-client.tsx");
  assert.ok(formulaire.includes('"/api/espace-client/connexion"'));
  assert.match(formulaire, /Si un compte existe pour/);
});

test("l'ecran client n'appelle aucune route admin hors deconnexion existante", () => {
  const ecran = lire("components/espace-client/mon-espace.tsx");
  assert.doesNotMatch(ecran, /\/api\/admin\/(?!deconnexion)/);
  assert.ok(ecran.includes('"/api/admin/deconnexion"'));
  // Aucune navigation ni compteur de plateforme.
  assert.doesNotMatch(ecran, /AdminDashboard|Centre de contrôle|clients\.view/);
});

test("les regles d'affichage client sont posees dans l'ecran", () => {
  const ecran = lire("components/espace-client/mon-espace.tsx");
  // Administrer seulement si role suffisant et lien HTTPS reel.
  assert.match(ecran, /rolePeutAdministrer\(espace\.role\)/);
  assert.match(ecran, /lienAdministrationSite\(lien\)/);
  assert.match(ecran, /lienHttpsSite\(site\.url\)/);
  // Vides explicites distincts des erreurs.
  assert.match(ecran, /Aucun site pour le moment/);
  assert.match(ecran, /Aucun achat/);
  assert.match(ecran, /Aucune démarche pour le moment/);
  assert.match(ecran, /momentanément indisponibles/);
  // Reponse bornee comme la vitrine.
  assert.match(ecran, /MESSAGE_DEMANDE_MAX/);
  assert.match(ecran, /maxLength=\{MESSAGE_DEMANDE_MAX\}/);
  // Nouvelle demande : formulaire seulement si l'espace agence repond,
  // sinon repli explicite vers la vitrine, jamais d'envoi simule.
  assert.match(ecran, /mindgraphix\.com\/espace-client/);
  assert.match(ecran, /\/api\/espace-client\/demandes/);
  // Notice TOTP sans fausse inscription.
  assert.match(ecran, /Activez le second facteur depuis l’administration de votre site/);
  assert.doesNotMatch(ecran, /two-factor\/enable|enroll/);
  // Abonnement seulement si la reponse agence existe.
  assert.match(ecran, /Mon abonnement agence/);
  assert.match(ecran, /\/api\/espace-client\/agency/);
});
