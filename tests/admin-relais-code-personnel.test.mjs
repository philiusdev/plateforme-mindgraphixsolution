import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import test from "node:test";

const lire = (chemin) => readFile(new URL(chemin, import.meta.url), "utf8");

/**
 * Matrice des relais console vers mgs-vps (point 8, reverifiee dans le code
 * mgs actuel) : quand `mgs-vps` protege une mutation par le code personnel
 * (428 PHRASE_SECURITE_REQUISE via `exigerCodePersonnel`/`exigerEcriture`),
 * la console doit appeler `exigerReauthentification` APRES
 * `requirePlatformPermission` et AVANT le relais (`proxyAdmin`), pour que le
 * refus 428 plat atteigne le dialogue de confirmation du navigateur avant
 * tout appel au endpoint metier. Quand mgs ne demande pas de code (lectures,
 * reverification de compte fournisseur), la console ne garde pas davantage :
 * aucun dialogue parasite. Les ecritures de vitrine (brouillon, publication,
 * abandon) et d'annonces sont gardees avant le relais.
 *
 * Les permissions et les corps relayes ne changent pas : seuls l'import de
 * la garde et son appel dans les handlers listes sont attendus.
 */

const GARDE = "await exigerReauthentification(request, authorization.email)";

function extraireFonction(source, nom) {
  const debut = source.indexOf(`export async function ${nom}(`);
  assert.notEqual(debut, -1, `fonction ${nom} introuvable`);
  const suivantes = ["GET", "POST", "PATCH", "PUT", "DELETE"]
    .map((autre) => source.indexOf(`export async function ${autre}(`, debut + 1))
    .concat(source.indexOf("\nasync function ", debut + 1) + 1)
    .filter((position) => position > debut);
  const fin = suivantes.length > 0 ? Math.min(...suivantes) : source.length;
  return source.slice(debut, fin);
}

function extraireHelper(source, nom) {
  const debut = source.indexOf(`async function ${nom}(`);
  assert.notEqual(debut, -1, `helper ${nom} introuvable`);
  const fin = source.indexOf("\nexport ", debut + 1);
  return source.slice(debut, fin === -1 ? source.length : fin);
}

/**
 * Garde apres la permission et avant le relais, dans le corps du handler.
 */
function assertGardeAvantRelais(corps, etiquette) {
  const permission = corps.indexOf("requirePlatformPermission(request,");
  const garde = corps.indexOf(GARDE);
  const relais = corps.indexOf("proxyAdmin(request");
  assert.notEqual(permission, -1, `${etiquette} : permission introuvable`);
  assert.notEqual(garde, -1, `${etiquette} : garde du code personnel absente`);
  assert.ok(garde > permission, `${etiquette} : la garde doit suivre la permission`);
  assert.notEqual(relais, -1, `${etiquette} : relais introuvable`);
  assert.ok(garde < relais, `${etiquette} : la garde (428 sans code) doit preceder le relais`);
  assert.match(
    corps,
    /if \(reauthentification\) return reauthentification;/,
    `${etiquette} : le refus de la garde doit etre renvoye tel quel`,
  );
}

test("relais devis et factures : creation, envoi, decision, emission et encaissement gardes avant relais", async () => {
  const devis = await lire("../app/api/admin/agency/devis/route.ts");
  assert.match(devis, /import \{ exigerReauthentification \} from "@\/lib\/admin-step-up-http";/);
  assertGardeAvantRelais(extraireFonction(devis, "POST"), "devis POST");
  assert.doesNotMatch(extraireFonction(devis, "GET"), /exigerReauthentification/, "devis GET sans code");

  const devisId = await lire("../app/api/admin/agency/devis/[id]/route.ts");
  assertGardeAvantRelais(extraireFonction(devisId, "PATCH"), "devis PATCH (envoi)");
  assertGardeAvantRelais(extraireFonction(devisId, "POST"), "devis POST (decision)");
  assert.doesNotMatch(extraireFonction(devisId, "GET"), /exigerReauthentification/, "devis[id] GET sans code");

  const factureContrat = await lire("../app/api/admin/agency/contrats/[id]/facture/route.ts");
  assertGardeAvantRelais(extraireFonction(factureContrat, "POST"), "contrats facture POST");

  const facture = await lire("../app/api/admin/agency/factures/[id]/route.ts");
  assertGardeAvantRelais(extraireFonction(facture, "PATCH"), "factures PATCH (encaissement)");
  assert.doesNotMatch(extraireFonction(facture, "GET"), /exigerReauthentification/, "factures GET sans code");
});

test("relais comptes fournisseurs : mutations et mode gardes, lectures et reverification sans code (mgs n'en demande pas)", async () => {
  const comptes = await lire("../app/api/admin/development/comptes/route.ts");
  for (const methode of ["POST", "PATCH", "DELETE"]) {
    assertGardeAvantRelais(extraireFonction(comptes, methode), `comptes ${methode}`);
  }
  assert.doesNotMatch(extraireFonction(comptes, "GET"), /exigerReauthentification/, "comptes GET sans code");

  const mode = await lire("../app/api/admin/development/comptes/mode/route.ts");
  assertGardeAvantRelais(extraireFonction(mode, "PUT"), "comptes mode PUT");

  // Ecriture collaborative : un seul helper pour PUT et POST, garde avant le relais.
  const fichiers = await lire("../app/api/admin/development/comptes/fichiers/route.ts");
  assertGardeAvantRelais(extraireHelper(fichiers, "relayerEcriture"), "fichiers ecriture (PUT/POST)");
  assert.doesNotMatch(extraireFonction(fichiers, "GET"), /exigerReauthentification/, "fichiers GET sans code");

  // mgs : permission `development.view` + limite fournisseur seulement, jamais 428.
  const verifier = await lire("../app/api/admin/development/comptes/verifier/route.ts");
  assert.doesNotMatch(verifier, /exigerReauthentification|exigerCodePersonnel/, "comptes verifier sans code, comme mgs");
});

test("relais membres : invitation et retrait gardes avant relais", async () => {
  const inviter = await lire("../app/api/admin/membres/inviter/route.ts");
  assertGardeAvantRelais(extraireFonction(inviter, "POST"), "membres inviter POST");

  const retirer = await lire("../app/api/admin/membres/retirer/route.ts");
  assertGardeAvantRelais(extraireHelper(retirer, "retirer"), "membres retirer (POST/DELETE)");
});

test("relais rotation des identifiants : garde apres le role secrets.manage, avant le relais", async () => {
  const credential = await lire("../app/api/admin/sites/credential/route.ts");
  const post = extraireFonction(credential, "POST");
  assertGardeAvantRelais(post, "credential POST");
  assert.ok(
    post.indexOf("secrets.manage") < post.indexOf(GARDE),
    "credential POST : le role secrets.manage reste verifie avant la garde",
  );
});

test("relais liaison de site : PATCH garde ; liaison de depot deja couverte par exigerCodePersonnel, lecture sans code", async () => {
  const liaison = await lire("../app/api/admin/sites/[siteId]/route.ts");
  assertGardeAvantRelais(extraireFonction(liaison, "PATCH"), "liaison site PATCH");
  assert.doesNotMatch(liaison, /Aucun code personnel ici/, "la doc de liaison ne doit plus nier la garde mgs");

  // Deja conforme avant ce correctif : ne pas toucher, seulement le prouver.
  const depot = await lire("../app/api/admin/sites/[siteId]/github-repository/route.ts");
  const post = extraireFonction(depot, "POST");
  assert.match(post, /await exigerCodePersonnel\(request, authorization\.email\)/);
  assert.ok(
    post.indexOf("await exigerCodePersonnel(request, authorization.email)") < post.indexOf("proxyAdmin(request"),
    "github-repository POST : la garde precede le relais",
  );
  assert.doesNotMatch(extraireFonction(depot, "GET"), /exigerCodePersonnel|exigerReauthentification/, "github-repository GET sans code");
});

test("relais OpenRouter : PUT et DELETE gardes (mgs exigerEcriture, 428 sans code), GET sans code", async () => {
  const openrouter = await lire("../app/api/admin/systeme/openrouter/route.ts");
  assertGardeAvantRelais(extraireFonction(openrouter, "PUT"), "openrouter PUT");
  assertGardeAvantRelais(extraireFonction(openrouter, "DELETE"), "openrouter DELETE");
  assert.doesNotMatch(extraireFonction(openrouter, "GET"), /exigerReauthentification/, "openrouter GET sans code");
});

test("relais reinitialisations TOTP et code personnel : garde apres la permission, avant lecture du corps et relais", async () => {
  const totp = await lire("../app/api/admin/securite/totp/reinitialiser/route.ts");
  const postTotp = extraireFonction(totp, "POST");
  assertGardeAvantRelais(postTotp, "totp reinitialiser POST");
  assert.ok(
    postTotp.indexOf(GARDE) < postTotp.indexOf("schema.safeParse"),
    "totp POST : 428 sans code avant toute lecture du corps",
  );
  assert.ok(
    postTotp.indexOf(GARDE) < postTotp.indexOf("appelMgs("),
    "totp POST : 428 sans code avant l'appel au registre",
  );

  const resetCode = await lire("../app/api/admin/security-phrase/reset/route.ts");
  assertGardeAvantRelais(extraireFonction(resetCode, "POST"), "security-phrase reset POST");
});

test("relais vitrine : brouillon, publication et abandon gardes avant relais ; lecture sans code", async () => {
  const vitrine = await lire("../app/api/admin/agency/vitrine/route.ts");
  assertGardeAvantRelais(extraireFonction(vitrine, "PATCH"), "vitrine PATCH (brouillon)");
  assertGardeAvantRelais(extraireFonction(vitrine, "POST"), "vitrine POST (publication)");
  assertGardeAvantRelais(extraireFonction(vitrine, "DELETE"), "vitrine DELETE (abandon)");
  assert.doesNotMatch(extraireFonction(vitrine, "GET"), /exigerReauthentification/, "vitrine GET sans code");

  const annonces = await lire("../app/api/admin/annonces/route.ts");
  for (const methode of ["POST", "PATCH", "DELETE"]) {
    assertGardeAvantRelais(extraireFonction(annonces, methode), `annonces ${methode}`);
  }
  assert.doesNotMatch(extraireFonction(annonces, "GET"), /exigerReauthentification/, "annonces GET sans code");
});
