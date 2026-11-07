import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import test from "node:test";

import {
  CODE_REAUTHENTIFICATION_REQUISE,
  MESSAGE_REAUTHENTIFICATION_REQUISE,
} from "../lib/admin-step-up-partage.ts";

const lire = (chemin) => readFile(new URL(chemin, import.meta.url), "utf8");

test("le refus de confirmation est un contrat partage et non recopie", async () => {
  const route = await lire("../lib/admin-step-up-http.ts");
  assert.match(route, /status: 428/);
  assert.match(route, /CODE_REAUTHENTIFICATION_REQUISE/);
  assert.match(route, /MESSAGE_REAUTHENTIFICATION_REQUISE/);
  assert.match(route, /"cache-control": "no-store, private"/);
  assert.equal(CODE_REAUTHENTIFICATION_REQUISE, "AUTH_RECENTE_REQUISE");
  assert.match(MESSAGE_REAUTHENTIFICATION_REQUISE, /chiffres reçu par e-mail/);
  assert.match(route, /CODE_PHRASE_SECURITE_A_CONFIGURER/);
  assert.match(route, /CODE_PHRASE_SECURITE_REQUISE/);
  assert.match(route, /noter_echec_code_securite_admin/);
  assert.match(route, /ADMIN_PROPRIETAIRE_EMAIL/);
  assert.match(route, /codeMaitreValide/);
  assert.match(route, /confirmationEmailRequise\s*\?\s*codesValides\.find/);
  assert.match(route, /compte_administrateur_verrouille/);
});

test("le navigateur reconnait le code, demande confirmation puis rejoue la requete", async () => {
  const client = await lire("../components/admin/reauthentification.tsx");
  assert.match(client, /CODE_REAUTHENTIFICATION_REQUISE/);
  assert.match(client, /reponse\.status !== 428/);
  assert.match(client, /demanderReauthentification\(\)/);
  assert.match(client, /fetch\(entree, \{ \.\.\.init, headers \}\)/);
  assert.match(client, /CODE_PHRASE_SECURITE_A_CONFIGURER/);
  assert.match(client, /\/api\/admin\/security-phrase/);
  assert.match(client, /encoderPhraseSecurite/);
  assert.match(client, /\/api\/admin\/session/);
  assert.match(client, /step_up: true/);
  assert.match(client, /token: valeur/);
});

test("la confirmation e-mail des actions reprend l’écran de code de connexion", async () => {
  const connexion = await lire("../components/admin-login-form.tsx");
  const actions = await lire("../components/admin/reauthentification.tsx");
  const styles = await lire("../components/admin/reauthentification.module.css");

  for (const ecran of [connexion, actions]) {
    assert.match(ecran, /auth-login-step--email-code/);
    assert.match(ecran, /auth-login-email-header/);
    assert.match(ecran, /auth-login-step-progress/);
    assert.match(ecran, /auth-login-code-count/);
  }
  assert.match(actions, /import \{ createPortal \} from "react-dom"/);
  assert.equal((actions.match(/return createPortal\(/g) ?? []).length, 2);
  assert.equal((actions.match(/document\.body,/g) ?? []).length, 2);
  assert.match(actions, /data-mode="email"/);
  assert.match(actions, /legende="Code reçu par e-mail"/);
  assert.match(styles, /\.overlay\s*\{[^}]*z-index:\s*1400/s);
  assert.match(styles, /\.overlay\[data-mode="email"\]\s*\{[^}]*background:\s*#050505/s);
  assert.match(styles, /\.boite\[data-mode="email"\]/);
  assert.match(styles, /#d7a07b/);
});

test("le code personnel utilise le même terminal à la connexion et pour les actions sensibles", async () => {
  const connexion = await lire("../components/admin-login-security-form.tsx");
  const actions = await lire("../components/admin/reauthentification.tsx");
  const styles = await lire("../components/admin/reauthentification.module.css");
  const stylesCases = await lire("../components/admin/code-segmente.module.css");
  const codeSegmente = await lire("../components/admin/code-segmente.tsx");

  for (const interfaceCode of [connexion, actions]) {
    assert.match(interfaceCode, /<CodeSegmente/);
    assert.match(interfaceCode, /label="Saisissez votre code personnel dans les huit cases du terminal"/);
  }
  assert.match(codeSegmente, /pattern=\{numerique \?/);
  assert.match(codeSegmente, /`\[0-9\]\{\$\{longueur\}\}`/);
  assert.match(codeSegmente, /Array\.from\(\{ length: longueur \}/);
  assert.match(codeSegmente, /maxLength=\{longueur\}/);
  assert.match(codeSegmente, /onChange=\{\(evenement\) => suivant\(evenement\.target\.value\)\}/);
  assert.match(codeSegmente, /x21-\\\\x7e/);
  assert.match(codeSegmente, /<span className=\{styles\.cases\}>\{cases\}<\/span>/);
  assert.match(stylesCases, /\.champ:focus-within \.cases > span\[data-etat="suivante"\]::after/);
  assert.match(stylesCases, /@keyframes curseur-terminal/);
  assert.match(stylesCases, /--terminal-orange:\s*#ff7900/);
  assert.doesNotMatch(stylesCases, /#(?:00[89a-f][0-9a-f]{3}|[0-9a-f]{2}00ff|(?:00f|0af|39f))/i);
  assert.doesNotMatch(styles, /linear-gradient\(var\(--hud-grille/);
  assert.match(actions, /onComplete=\{\(valeur\) => void verifier\(valeur\)\}/);
  assert.match(actions, /numerique\s+masque\s+inputRef=\{champCode\}/);
  assert.match(stylesCases, /@keyframes code-case-pulse/);
});

test("la demande du code confidentiel reprend l’écran authentificateur de connexion", async () => {
  const pageConnexion = await lire("../app/connexion/page.tsx");
  const connexion = await lire("../components/admin-login-security-form.tsx");
  const dialogue = await lire("../components/admin/reauthentification.tsx");
  const styles = await lire("../components/admin/reauthentification.module.css");
  const stylesConnexion = await lire("../app/cockpit-design.css");
  const stylesCases = await lire("../components/admin/code-segmente.module.css");
  const matrice = await lire("../components/admin/security-matrix.tsx");

  assert.match(pageConnexion, /<SecurityMatrix \/>/);
  for (const ecran of [connexion, dialogue]) {
    assert.match(ecran, /auth-login-step-header--security/);
    assert.match(ecran, /ÉTAPE 2 · AUTHENTIFICATEUR/);
    assert.match(ecran, /auth-login-step-progress/);
    assert.match(ecran, /MGS · CODE CONFIDENTIEL/);
  }
  assert.match(dialogue, /auth-login-step--security auth-login-dialog/);
  assert.match(dialogue, /<SecurityMatrix inline \/>/);
  assert.match(dialogue, /data-mode=\{mode\}/);
  assert.match(dialogue, /mode !== "saisir" && <p className=\{styles\.texte\}/);
  assert.match(dialogue, /variante=\{mode === "saisir" \? "matrix" : "standard"\}/);
  assert.match(dialogue, /masque=\{mode === "saisir" \|\| !codeVisible\}/);
  assert.match(dialogue, /className=\{styles\.ecranEntete\}/);
  assert.match(styles, /\.boite\[data-mode="saisir"\] \.auth-login-terminal/);
  assert.doesNotMatch(styles, /matrix-circuit-(?:pulse|flow)/);
  assert.match(stylesConnexion, /\.security-circuit-pulse\s*\{[^}]*animation:\s*security-circuit-travel/s);
  assert.match(stylesConnexion, /\.security-matrix span\s*\{[^}]*animation:\s*security-matrix-fall/s);
  assert.match(styles, /\.boite\[data-mode="saisir"\] button\.auth-login-submit/);
  assert.match(stylesCases, /\.champ\[data-variante="matrix"\] \.cases > span/);
  assert.ok(stylesCases.lastIndexOf(".champ:focus-within .cases > span {") < stylesCases.lastIndexOf(".champ[data-variante=\"matrix\"]:focus-within"));
  assert.match(matrice, /if \(inline\) return <MatrixBackground \/>/);
});

test("chaque administrateur conserve une empreinte personnelle et peut la réinitialiser par e-mail", async () => {
  const route = await lire("../app/api/admin/security-phrase/route.ts");
  assert.match(route, /export async function GET/);
  assert.match(route, /eq\("credential_version", 2\)/);
  assert.match(route, /export async function POST/);
  assert.match(route, /reauthentificationRecente\(request, authorization\.email\)/);
  assert.match(route, /phrase_hash: empreinte\.hash/);
  assert.match(route, /credential_version: 2/);
  assert.match(route, /export async function PATCH/);
  assert.match(route, /await exigerReauthentification\(request, authorization\.email\)/);
  assert.match(route, /export async function PUT/);
  assert.match(route, /action: "phrase_securite_reinitialisee"/);
  assert.doesNotMatch(route, /detail: \{[^}]*phrase_hash/);

  const tableauDeBord = await lire("../components/admin-dashboard.tsx");
  assert.match(tableauDeBord, /<DialoguePhraseSecurite ownerAccount=\{dashboard\.admin_compte_proprietaire\}/);
  assert.doesNotMatch(tableauDeBord, /philippefaizsanon@gmail\.com/);
  const routeTableauDeBord = await lire("../app/api/admin/route.ts");
  assert.match(routeTableauDeBord, /admin_compte_proprietaire: authorization\.email === ADMIN_PROPRIETAIRE_EMAIL/);
  assert.match(tableauDeBord, /demanderReauthentification\(\)/);
  assert.match(tableauDeBord, /onReinitialiserPhrase=\{reinitialiserPhraseSecurite\}/);
  assert.match(tableauDeBord, /onConfigurerCode=\{configurerCodeSecurite\}/);

  const migration = await lire("../supabase/migrations/202611020003_code_securite_admin.sql");
  assert.match(migration, /credential_version smallint not null default 1/);
  assert.match(migration, /check \(credential_version in \(1, 2\)\)/);

  const migrationMaitre = await lire("../supabase/migrations/202611020004_proprietaire_et_code_maitre_admin.sql");
  assert.match(migrationMaitre, /admin_security_attempts/);
  assert.match(migrationMaitre, /noter_echec_code_securite_admin/);
  assert.match(migrationMaitre, /admin_security_attempts.*?for update/s);
  assert.match(migrationMaitre, /philippefaizsanon@gmail\.com/);
  assert.match(migrationMaitre, /platform_admins_proteger_proprietaire_fondateur/);
  assert.match(migrationMaitre, /new\.role is distinct from 'owner'/);
});

test("le code du propriétaire Philippe est le code maître des administrateurs", async () => {
  const code = await lire("../lib/admin-security-phrase.ts");
  assert.match(code, /ADMIN_PROPRIETAIRE_EMAIL = "philippefaizsanon@gmail\.com"/);
  const route = await lire("../app/api/admin/security-phrase/route.ts");
  assert.match(route, /masterAvailable: codeMaitreDisponible/);
  const menu = await lire("../components/admin/menu-compte.tsx");
  assert.match(menu, /code maître de Philippe est valable pour les actions sensibles/);
  assert.match(menu, /Votre code personnel et le code maître de Philippe sont acceptés/);
  const dialogue = await lire("../components/admin/reauthentification.tsx");
  assert.match(dialogue, /code maître de Philippe/);
});

test("le propriétaire fondateur ne peut être retiré ni rétrogradé", async () => {
  const route = await lire("../app/api/admin/registre/route.ts");
  assert.match(route, /Le compte propriétaire principal de Philippe ne peut être retiré ni rétrogradé/);
  const ui = await lire("../components/admin-registre.tsx");
  assert.match(ui, /philippefaizsanon@gmail\.com/);
  assert.match(ui, /Propriétaire fondateur protégé/);
  const migration = await lire("../supabase/migrations/202611020004_proprietaire_et_code_maitre_admin.sql");
  assert.match(migration, /before update or delete on public\.platform_admins/);
});

test("les mutations critiques demandent le code personnel et un code e-mail recent", async () => {
  const attendus = new Map([
    ["../app/api/admin/registre/route.ts", 3],
    ["../app/api/admin/sites/credential/route.ts", 1],
    ["../app/api/admin/sites/deploy/route.ts", 1],
    ["../app/api/admin/sites/provision/route.ts", 1],
    ["../app/api/admin/sites/suppression/route.ts", 1],
  ]);

  for (const [chemin, minimum] of attendus) {
    const code = await lire(chemin);
    assert.match(code, /await exigerReauthentification\(request, authorization\.email\)/, chemin);
    assert.ok(
      (code.match(/await exigerReauthentification\(request, authorization\.email\)/g) ?? []).length >= minimum,
      `${chemin} doit appeler la garde ${minimum} fois`,
    );
  }

  const code = await lire("../app/api/admin/sites/[siteId]/code/route.ts");
  assert.equal((code.match(/await exigerCodePersonnel\(request, authorization\.email\)/g) ?? []).length, 2);
  const archivage = await lire("../app/api/admin/sites/archive/route.ts");
  assert.match(archivage, /await exigerCodePersonnel\(request, authorization\.email\)/);
});

test("les mutations agence, messages et vitrine exigent aussi le code de sécurité", async () => {
  const attentes = new Map([
    ["../app/api/admin/agency/config/route.ts", /exigerReauthentification\(request, autorisation\.email\)/],
    ["../app/api/admin/agency/demandes/[id]/messages/route.ts", /exigerCodePersonnel\(request, acces\.agent\.email\)/],
    ["../app/api/admin/agency/vitrine/route.ts", /exigerCodePersonnel\(request, autorisation\.email\)/],
    ["../app/api/admin/agency/vitrine/media/route.ts", /exigerCodePersonnel\(request, autorisation\.email\)/],
    ["../app/api/admin/agency/vitrine/historique/route.ts", /exigerReauthentification\(request, autorisation\.email\)/],
    ["../app/api/admin/agency/vitrine/medias/route.ts", /exigerReauthentification\(request, autorisation\.email\)/],
    ["../app/api/admin/leads/convert/route.ts", /exigerCodePersonnel\(request, authorization\.email\)/],
  ]);
  for (const [chemin, garde] of attentes) {
    assert.match(await lire(chemin), garde, chemin);
  }

  const configuration = await lire("../components/admin-agency-config.tsx");
  assert.match(configuration, /fetchAvecReauthentification\(URL_CONFIG/);
  const messages = await lire("../components/admin-agency-messages.tsx");
  assert.match(messages, /fetchAvecReauthentification\(`\/api\/admin\/agency\/demandes/);
  const vitrine = await lire("../components/admin-vitrine.tsx");
  assert.match(vitrine, /fetchAvecReauthentification\(URL_MEDIAS/);
  assert.match(vitrine, /fetchAvecReauthentification\(URL_MEDIA/);
  assert.match(vitrine, /fetchAvecReauthentification\(URL_VITRINE/);
});

test("la mise à jour du suivi des dossiers exige le code personnel et rejoue la requête", async () => {
  const route = await lire("../app/api/admin/suivi/route.ts");
  assert.match(route, /export async function PUT[\s\S]*?await exigerCodePersonnel\(request, authorization\.email\)/);

  const composant = await lire("../components/admin/suivi-dossiers.tsx");
  assert.match(composant, /fetchAvecReauthentification\("\/api\/admin\/suivi"/);
});

test("les modifications de notifications exigent le code personnel", async () => {
  const route = await lire("../app/api/admin/notifications/route.ts");
  assert.match(route, /export async function PATCH[\s\S]*?await exigerCodePersonnel\(request, authorization\.email\)/);

  const composant = await lire("../components/admin/centre-notifications.tsx");
  assert.equal(
    (composant.match(/fetchAvecReauthentification\("\/api\/admin\/notifications"/g) ?? []).length,
    2,
  );
});

test("les decisions d'argent passent toutes par la confirmation recente", async () => {
  // La route generique porte deux ecritures possibles — creation et
  // modification — et la garde doit etre posee sur les deux : un abonnement
  // s'ouvre par POST et se resilie par PATCH.
  const tableauDeBord = await lire("../app/api/admin/route.ts");
  assert.equal(
    (tableauDeBord.match(/await exigerReauthentification\(request, authorization\.email\)/g) ?? []).length,
    3,
  );
  assert.match(tableauDeBord, /const actionCritique/);
  assert.match(tableauDeBord, /permission === "billing\.manage"/);
  assert.match(tableauDeBord, /await exigerCodePersonnel\(request, authorization\.email\)/);

  const attendus = new Map([
    ["../app/api/admin/agency/formules/route.ts", /await exigerReauthentification\(request, autorisation\.email\)/],
    ["../app/api/admin/agency/contrats/[id]/facture/route.ts", /await exigerReauthentification\(request, agent\.email\)/],
    ["../app/api/admin/agency/factures/[id]/route.ts", /await exigerReauthentification\(request, agent\.email\)/],
  ]);

  for (const [chemin, motif] of attendus) {
    const code = await lire(chemin);
    assert.match(code, motif, chemin);
  }
});

test("les ecrans d'argent utilisent le rejeu", async () => {
  const devis = await lire("../components/admin-agency-devis.tsx");
  assert.match(devis, /fetchAvecReauthentification\(chemin/);

  const formules = await lire("../components/admin-billing-formules.tsx");
  assert.equal(
    (formules.match(/fetchAvecReauthentification\("\/api\/admin\/agency\/formules"/g) ?? []).length,
    2,
  );
});

test("les devis et les actions de demande qui engagent un montant sont couverts", async () => {
  const devis = await lire("../app/api/admin/agency/devis/route.ts");
  assert.match(devis, /await exigerReauthentification\(request, agent\.email\)/);

  const devisUnitaire = await lire("../app/api/admin/agency/devis/[id]/route.ts");
  assert.equal(
    (devisUnitaire.match(/await exigerReauthentification\(request, agent\.email\)/g) ?? []).length,
    2,
    "envoyer un devis et enregistrer une decision doivent tous deux confirmer",
  );

  for (const chemin of [
    "../app/api/admin/agency/requests/route.ts",
    "../app/api/admin/agency/requests/[id]/route.ts",
  ]) {
    const code = await lire(chemin);
    assert.match(code, /actionEngageUnMontant\(charge\.action\)/, chemin);
    assert.match(code, /await exigerReauthentification\(request, agent\.email\)/, chemin);
    assert.match(code, /await exigerCodePersonnel\(request, agent\.email\)/, chemin);
  }

  const suppression = await lire("../app/api/admin/route.ts");
  assert.match(suppression, /export async function DELETE[\s\S]*?await exigerReauthentification\(request, authorization\.email\)/);

  // La liste est la seule definition : si une action d'argent est ajoutee
  // ailleurs, elle ne sera pas protegee par accident.
  const validation = await lire("../lib/agency-validation.ts");
  assert.match(
    validation,
    /ACTIONS_ENGAGEANT_UN_MONTANT = \["chiffrer", "accepter", "marquer_payee"\]/,
  );

  const demandes = await lire("../components/admin-agency-requests.tsx");
  assert.match(demandes, /fetchAvecReauthentification\(URL_DEMANDES/);
});

test("les ecrans qui declenchent ces mutations utilisent le rejeu", async () => {
  const registre = await lire("../components/admin-registre.tsx");
  assert.equal((registre.match(/fetchAvecReauthentification\(URL_REGISTRE/g) ?? []).length, 3);

  const editeur = await lire("../components/admin/editeur-code.tsx");
  assert.equal((editeur.match(/fetchEditeurSecurise\(/g) ?? []).length, 5);
  assert.equal((editeur.match(/fetchAvecReauthentification\(/g) ?? []).length, 1);

  const tableauDeBord = await lire("../components/admin-dashboard.tsx");
  assert.match(tableauDeBord, /fetchAvecReauthentification\(chemin/);
  assert.match(tableauDeBord, /<DialogueReauthentification email=\{dashboard\.admin_email\} \/>/);
  assert.match(tableauDeBord, /onModifierPhrase=\{modifierPhraseSecurite\}/);
});
