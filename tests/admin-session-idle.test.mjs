import assert from "node:assert/strict";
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

const lire = (chemin) => readFile(new URL(chemin, import.meta.url), "utf8");

const CLE = "cle-de-test-pour-la-signature-d-activite";

function avecCle(fn) {
  const ancienne = process.env.SUPABASE_SERVICE_ROLE_KEY;
  process.env.SUPABASE_SERVICE_ROLE_KEY = CLE;
  try {
    return fn();
  } finally {
    if (ancienne === undefined) delete process.env.SUPABASE_SERVICE_ROLE_KEY;
    else process.env.SUPABASE_SERVICE_ROLE_KEY = ancienne;
  }
}

test("une preuve d'activite est signee, bornee et liee a l'adresse", () => {
  avecCle(() => {
    const maintenant = Date.now();
    const sessionDebut = maintenant - (DUREE_SESSION_MAX_SECONDES / 2) * 1000;
    const valeur = valeurActivite(" Admin@Example.com ", maintenant, sessionDebut);
    assert.ok(valeur);
    assert.match(valeur, /^\d+\.[A-Za-z0-9_-]+\.[0-9a-f]{64}$/);

    assert.equal(activiteRecente(valeur, "admin@example.com", maintenant), true);
    assert.equal(
      activiteRecente(valeur, "admin@example.com", maintenant + DUREE_INACTIVITE_SECONDES * 1000 - 1),
      true,
    );
    // Au-dela de l'heure inactive, la session est fermee.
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
  delete process.env.SUPABASE_SERVICE_ROLE_KEY;
  try {
    const valeur = valeurActivite("admin@example.com", Date.now());
    assert.equal(valeur, null);
    assert.equal(activiteRecente("1.abc.def", "admin@example.com", Date.now()), false);
  } finally {
    if (ancienne !== undefined) process.env.SUPABASE_SERVICE_ROLE_KEY = ancienne;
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

test("la garde et l'ecran appliquent la meme echeance", async () => {
  const garde = await lire("../lib/platform-admin-auth.ts");
  assert.match(garde, /activiteRecente\(preuveActivite, emailConnecte\)/);
  assert.match(garde, /fermerSessionInactive\(\)/);
  assert.match(garde, /rafraichirActivite\(emailConnecte, preuveActivite\)/);
  assert.match(garde, /Session inactive\. Reconnectez-vous pour continuer\./);

  const page = await lire("../app/page.tsx");
  assert.match(page, /activiteRecente\(cookieStore\.get\(NOM_COOKIE_ACTIVITE\)/);
});

test("les gardes des demandes partagent les contrôles d'activité et de verrouillage", async () => {
  const gardePlateforme = await lire("../lib/platform-admin-auth.ts");
  const gardeAgence = await lire("../lib/agency-requests.ts");
  const session = gardeAgence.indexOf("session = await lireSession(request)");
  const activite = gardeAgence.indexOf("verifierActiviteAdmin(request, session.email)");
  const role = gardeAgence.indexOf("roleAdministrationPlateforme(session.supabase, session.email)");
  const verrouillagePlateforme = gardeAgence.indexOf("verifierVerrouillageAdmin(session.email)");
  const memberships = gardeAgence.indexOf('.from("tenant_memberships")');
  const verrouillageTenant = gardeAgence.lastIndexOf("verifierVerrouillageAdmin(session.email)");

  assert.match(gardePlateforme, /export async function verifierActiviteAdmin/);
  assert.match(gardePlateforme, /export async function verifierVerrouillageAdmin/);
  assert.match(gardePlateforme, /activiteRecente\(preuveActivite, emailConnecte\)/);
  assert.match(gardePlateforme, /\.from\("admin_security_attempts"\)/);
  assert.ok(
    session >= 0 &&
      session < activite &&
      activite < role &&
      role < verrouillagePlateforme &&
      verrouillagePlateforme < memberships &&
      memberships < verrouillageTenant,
  );
});

test("la connexion pose l'echeance et la deconnexion l'efface", async () => {
  const session = await lire("../app/api/admin/session/route.ts");
  assert.match(session, /security_phrase_required: true/);
  assert.match(session, /security_phrase_configured: codePersonnelConfigure/);
  assert.doesNotMatch(session, /step_up|demandeStepUp|step_up_confirmed/);
  assert.match(session, /reponse\.cookies\.set\(NOM_COOKIE_ACTIVITE, "", \{ \.\.\.optionsCookieActivite\(\), maxAge: 0 \}\)/);
  const dialogue = await lire("../components/admin/reauthentification.tsx");
  assert.match(dialogue, /x-admin-security-phrase/);
  assert.doesNotMatch(dialogue, /\/api\/admin\/security-phrase\/verify-login/);
  const formulaireConnexion = await lire("../components/admin-login-security-form.tsx");
  assert.match(formulaireConnexion, /\/api\/admin\/security-phrase\/verify-login/);
  const secondFacteur = await lire("../app/api/admin/security-phrase/verify-login/route.ts");
  assert.match(secondFacteur, /export async function POST/);
  assert.match(secondFacteur, /credential_version === 2/);
  assert.match(secondFacteur, /noter_echec_code_securite_admin/);
  assert.match(secondFacteur, /reponse\.cookies\.set\(NOM_COOKIE_ACTIVITE, activite, optionsCookieActivite\(\)\)/);

  const deconnexion = await lire("../app/api/admin/deconnexion/route.ts");
  assert.match(deconnexion, /reponse\.cookies\.set\(NOM_COOKIE_ACTIVITE, "", \{ \.\.\.optionsCookieActivite\(\), maxAge: 0 \}\)/);
});
