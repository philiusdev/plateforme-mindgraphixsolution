import assert from "node:assert/strict";
import { createHmac } from "node:crypto";
import { readFile } from "node:fs/promises";
import test from "node:test";

import {
  DUREE_INACTIVITE_SECONDES,
  DUREE_SESSION_MAX_SECONDES,
  NOM_COOKIE_ACTIVITE,
  activiteRecente,
  valeurActivite,
  valeurCookie,
} from "../lib/admin-session-idle.ts";
import { formaterUptime } from "../components/admin/console-pro.ts";
import {
  DUREE_INACTIVITE_MINUTES,
  DUREE_SESSION_MAX_MINUTES,
  tempsRestantMinimalMs,
} from "../lib/duree-inactivite.ts";

const lire = (chemin) => readFile(new URL(chemin, import.meta.url), "utf8");

const CLE = "cle-de-test-pour-la-signature-d-activite";

function avecSecretsActivite(mgs, supabase, fn) {
  const ancienne = process.env.SUPABASE_SERVICE_ROLE_KEY;
  const dediee = process.env.MGS_ACTIVITE_SECRET;
  if (mgs === undefined) delete process.env.MGS_ACTIVITE_SECRET;
  else process.env.MGS_ACTIVITE_SECRET = mgs;
  if (supabase === undefined) delete process.env.SUPABASE_SERVICE_ROLE_KEY;
  else process.env.SUPABASE_SERVICE_ROLE_KEY = supabase;
  try {
    return fn();
  } finally {
    if (ancienne === undefined) delete process.env.SUPABASE_SERVICE_ROLE_KEY;
    else process.env.SUPABASE_SERVICE_ROLE_KEY = ancienne;
    if (dediee === undefined) delete process.env.MGS_ACTIVITE_SECRET;
    else process.env.MGS_ACTIVITE_SECRET = dediee;
  }
}

function avecCle(fn) {
  return avecSecretsActivite(CLE, undefined, fn);
}

test("seul MGS_ACTIVITE_SECRET signe et valide les preuves d'activite", () => {
  const maintenant = Date.now();
  const email = "admin@example.com";
  const charge = `${maintenant}.${maintenant}.${email}`;
  const emailEncode = Buffer.from(`${email}|${maintenant}`, "utf8").toString("base64url");
  const anciennePreuve = `${maintenant}.${emailEncode}.${createHmac("sha256", "ancienne-cle")
    .update(charge)
    .digest("hex")}`;

  avecSecretsActivite(CLE, "ancienne-cle", () => {
    const preuveMgs = valeurActivite(email, maintenant);
    assert.ok(preuveMgs);
    assert.equal(activiteRecente(preuveMgs, email, maintenant), true);

    delete process.env.MGS_ACTIVITE_SECRET;
    assert.equal(valeurActivite(email, maintenant), null);
    assert.equal(activiteRecente(preuveMgs, email, maintenant), false);
    assert.equal(activiteRecente(anciennePreuve, email, maintenant), false);
  });

  avecSecretsActivite(undefined, "ancienne-cle", () => {
    assert.equal(valeurActivite(email, maintenant), null);
    assert.equal(activiteRecente(anciennePreuve, email, maintenant), false);
  });
});

test("une preuve d'activite est signee, bornee et liee a l'adresse", () => {
  avecCle(() => {
    const maintenant = Date.now();
    // Debut et activite initiale confondus : les deux bornes convergent a
    // 12 h, donc l'echeance d'inactivite et le plafond absolu tombent ensemble.
    const sessionDebut = maintenant;
    const valeur = valeurActivite(" Admin@Example.com ", maintenant, sessionDebut);
    assert.ok(valeur);
    assert.match(valeur, /^\d+\.[A-Za-z0-9_-]+\.[0-9a-f]{64}$/);

    assert.equal(activiteRecente(valeur, "admin@example.com", maintenant), true);
    assert.equal(
      activiteRecente(valeur, "admin@example.com", maintenant + DUREE_INACTIVITE_SECONDES * 1000 - 1),
      true,
    );
    // Au-dela des douze heures sans activite, la session est fermee.
    assert.equal(
      activiteRecente(valeur, "admin@example.com", maintenant + DUREE_INACTIVITE_SECONDES * 1000 + 1),
      false,
    );
    // Une session qui depasse 12 heures depuis l'initiation est refusee.
    assert.equal(
      activiteRecente(valeur, "admin@example.com", maintenant + DUREE_SESSION_MAX_SECONDES * 1000 + 1),
      false,
    );
    // Le cookie d'une autre adresse ne vaut rien.
    assert.equal(activiteRecente(valeur, "autre@example.com", maintenant), false);
  });
});

test("bornes 12 h : les deux durees convergent et l'absolu gagne malgre une activite recente", () => {
  assert.equal(DUREE_INACTIVITE_MINUTES, 12 * 60);
  assert.equal(DUREE_SESSION_MAX_MINUTES, 12 * 60);
  assert.equal(DUREE_INACTIVITE_SECONDES, 12 * 60 * 60);
  assert.equal(DUREE_SESSION_MAX_SECONDES, DUREE_INACTIVITE_SECONDES);

  avecCle(() => {
    const debut = 1_800_000_000_000;
    const heure = 60 * 60 * 1000;
    const sansActiviteDepuisDebut = valeurActivite("admin@example.com", debut, debut);
    assert.ok(sansActiviteDepuisDebut);

    // Activite a 11 h 59 : encore valide, dans les deux bornes.
    assert.equal(
      activiteRecente(sansActiviteDepuisDebut, "admin@example.com", debut + 11 * heure + 59 * 60 * 1000),
      true,
    );
    // 12 h 01 sans activite : refusee.
    assert.equal(
      activiteRecente(sansActiviteDepuisDebut, "admin@example.com", debut + 12 * heure + 60 * 1000),
      false,
    );

    // Activite il y a une minute, mais plafond absolu depasse d'une seconde :
    // refusee, le rafraichissement ne repousse jamais le debut de session.
    const activiteRecentePreuve = valeurActivite(
      "admin@example.com",
      debut + 12 * heure - 60 * 1000,
      debut,
    );
    assert.ok(activiteRecentePreuve);
    assert.equal(
      activiteRecente(activiteRecentePreuve, "admin@example.com", debut + 12 * heure + 1000),
      false,
    );
  });
});

test("bandeau : echeance estimee au minimum des deux bornes, fenetre de 30 minutes, heures lisibles", async () => {
  const debut = 1_800_000_000_000;
  const heure = 60 * 60 * 1000;
  const minute = 60 * 1000;

  // Activite recente mais session vieille : c'est le plafond absolu qui borne
  // (5 min restantes), pas l'inactivite (pres de 12 h restantes).
  assert.equal(
    tempsRestantMinimalMs(debut + 11 * heure + 55 * minute, debut + 11 * heure + 50 * minute, debut),
    5 * minute,
  );
  // Sans debut connu, seule l'inactivite borne l'estimation.
  assert.equal(tempsRestantMinimalMs(debut + 11 * heure + 45 * minute, debut, null), 15 * minute);
  // Sans aucune borne connue, rien a estimer.
  assert.equal(tempsRestantMinimalMs(debut, null, null), null);
  // Echeance passee : valeur nulle ou negative, le bandeau se cache.
  assert.ok(tempsRestantMinimalMs(debut + 12 * heure + minute, debut, debut) <= 0);

  // Le formatage existant sait dire les heures sans « ~720 min ».
  assert.equal(formaterUptime(2 * 3600 + 15 * 60), "2 h 15 min");
  assert.equal(formaterUptime(3600 + 60), "1 h 1 min");

  const bandeau = await lire("../components/admin/bandeau-expiration.tsx");
  assert.match(bandeau, /FENETRE_ALERTE_MS = 30 \* 60 \* 1000/);
  assert.match(bandeau, /tempsRestantMinimalMs\(maintenant, derniereActiviteMs, debutSessionMs\)/);
  assert.match(bandeau, /formaterUptime\(Math\.ceil\(restantesMs \/ 1000\)\)/);
  assert.doesNotMatch(bandeau, /\{minutes\} min/);
  // Le bouton garde exactement son mecanisme : une relecture autorisee.
  assert.match(bandeau, /Rester connecté/);
  assert.match(bandeau, /onClick=\{onResterConnecte\}/);

  const tableauDeBord = await lire("../components/admin-dashboard.tsx");
  assert.match(tableauDeBord, /debutSessionMs=\{debutSessionMs\}/);
  assert.match(tableauDeBord, /onResterConnecte=\{\(\) => void lire\(\["metrics"\]\)\}/);
});

test("toute alteration ferme la session, y compris une prolongation", () => {
  avecCle(() => {
    const maintenant = Date.now();
    const valeur = valeurActivite("admin@example.com", maintenant);
    assert.ok(valeur);

    const [horodatage, email, signature] = valeur.split(".");
    const signatureAlteree = signature.replace(/^./, signature[0] === "a" ? "b" : "a");
    assert.equal(activiteRecente(`${horodatage}.${email}.${signatureAlteree}`, "admin@example.com", maintenant), false);

    // Reculer l'horodatage dans la charge ne suffit pas : la signature ne suit
    // plus. C'est la propriete qui empeche un cookie vole de se prolonger.
    const prolonge = `${maintenant + 3600_000}.${email}.${signature}`;
    assert.equal(activiteRecente(prolonge, "admin@example.com", maintenant), false);

    assert.equal(activiteRecente("", "admin@example.com", maintenant), false);
    assert.equal(activiteRecente("n-importe-quoi", "admin@example.com", maintenant), false);
  });
});

test("sans cle de signature, aucune activite n'est reconnue", () => {
  const ancienne = process.env.SUPABASE_SERVICE_ROLE_KEY;
  const dediee = process.env.MGS_ACTIVITE_SECRET;
  delete process.env.SUPABASE_SERVICE_ROLE_KEY;
  delete process.env.MGS_ACTIVITE_SECRET;
  try {
    const valeur = valeurActivite("admin@example.com", Date.now());
    assert.equal(valeur, null);
    assert.equal(activiteRecente("1.abc.def", "admin@example.com", Date.now()), false);
  } finally {
    if (ancienne !== undefined) process.env.SUPABASE_SERVICE_ROLE_KEY = ancienne;
    if (dediee !== undefined) process.env.MGS_ACTIVITE_SECRET = dediee;
  }
});

test("le cookie est lu dans l'en-tete sans dependre de next/headers", () => {
  const requete = new Request("https://exemple.test/api/admin", {
    headers: { cookie: `autre=1; ${NOM_COOKIE_ACTIVITE}=valeur%2Esignee; derniere=2` },
  });
  assert.equal(valeurCookie(requete, NOM_COOKIE_ACTIVITE), "valeur.signee");
  assert.equal(valeurCookie(requete, "absent"), null);
  assert.equal(valeurCookie(new Request("https://exemple.test/"), NOM_COOKIE_ACTIVITE), null);
  const casse = new Request("https://exemple.test/", {
    headers: { cookie: `${NOM_COOKIE_ACTIVITE}=%E0%A4%A` },
  });
  assert.equal(valeurCookie(casse, NOM_COOKIE_ACTIVITE), null);
});

test("la garde et l'ecran interrogent la meme autorite", async () => {
  // La console ne tient plus sa propre echeance : Better Auth porte la duree
  // de session, et l'API verifie a chaque appel la signature, la marque TOTP
  // et le role du registre.
  const garde = await lire("../lib/platform-admin-auth.ts");
  assert.match(garde, /verifierSessionAdministrateur/);
  assert.match(garde, /verifierActiviteAdmin\(request, session\.email\)/);

  const client = await lire("../lib/mgs-api/admin-auth.ts");
  assert.match(client, /\/v1\/admin\/session/);
  assert.match(client, /requires_totp/);
  assert.match(client, /requires_enrollment/);

  const page = await lire("../app/(console)/page.tsx");
  assert.match(page, /verifierSessionAdministrateur/);
  assert.match(page, /entetesDepuisCookies/);
  assert.match(page, /activiteRecente\(activite, resultat\.email\)/);
  assert.match(page, /sessionDebutDepuisValeur\(activite\)/);
  assert.match(page, /<AdminDashboard debutSessionMs=\{admin\.debutSessionMs\} \/>/);
  assert.doesNotMatch(page, /@supabase\/|createClient|getAdminClient/);
});

test("l'ancienne garde des demandes ne lit plus ni session locale ni verrouillage direct", async () => {
  // Le metier des demandes vit dans mgs-vps : la console relaie les routes
  // agence avec requirePlatformPermission, qui applique activite et limite
  // au point d'appel unique. L'ancienne lecture de session, du registre et
  // des appartenances dans agency-requests est retiree.
  const gardePlateforme = await lire("../lib/platform-admin-auth.ts");
  const gardeAgence = await lire("../lib/agency-requests.ts");
  const routeDemandes = await lire("../app/api/admin/agency/requests/route.ts");

  assert.match(gardePlateforme, /export async function verifierActiviteAdmin/);
  assert.match(gardePlateforme, /export async function verifierVerrouillageAdmin/);
  assert.match(gardePlateforme, /activiteRecente\(preuveActivite, emailConnecte\)/);
  assert.match(gardePlateforme, /VERROUILLAGE_ADMIN_NON_PORTE/);
  assert.doesNotMatch(gardePlateforme, /\.from\("admin_security_attempts"\)|@supabase\/|getAdminClient|creerClientServeur/);

  assert.match(gardeAgence, /AGENCE_METIER_NON_PORTE/);
  assert.match(gardeAgence, /status:\s*503/);
  assert.doesNotMatch(gardeAgence, /lireSession\(request\)|\.from\("tenant_memberships"\)|@supabase\/|getAdminClient|creerClientServeur/);
  assert.match(routeDemandes, /requirePlatformPermission\(request, "agency\.view"\)/);
  assert.match(routeDemandes, /requirePlatformPermission\(request, "agency\.manage"\)/);
});

test("la connexion echange le jeton et la deconnexion revoque la session", async () => {
  const session = await lire("../app/api/admin/session/route.ts");
  assert.match(session, /\/api\/auth\/magic-link\/verify/);
  assert.match(session, /recopierCookies/);
  assert.match(session, /requires_totp/);
  assert.match(session, /requires_enrollment/);
  assert.match(session, /NOM_COOKIE_ACTIVITE/);
  assert.match(session, /valeurActivite\(emailAdministrateur/);

  const deconnexion = await lire("../app/api/admin/deconnexion/route.ts");
  assert.match(deconnexion, /\/v1\/admin\/deconnexion/);
  assert.match(deconnexion, /recopierCookies/);
  assert.match(deconnexion, /Clear-Site-Data/);
});
