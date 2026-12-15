import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import test from "node:test";

const lire = (chemin) => readFile(new URL(chemin, import.meta.url), "utf8");

test("les gardes critiques délèguent la vérification du code à mgs-vps", async () => {
  const route = await lire("../lib/admin-step-up-http.ts");
  assert.match(route, /status: reponse\.status/);
  assert.match(route, /"cache-control": "no-store, private"/);
  assert.match(route, /\/v1\/admin\/security-phrase\/verifier/);
  assert.match(route, /entetesRelayes\(request\.headers\)/);
  assert.match(route, /export function exigerReauthentification/);
  assert.match(route, /return exigerCodePersonnel\(request, email\)/);
  assert.doesNotMatch(route, /admin_authenticators|TOTP|getAdminClient|supabase|noter_echec/);
  // Les codes de refus viennent de l'API et sont recopiés tels quels.
  assert.match(route, /code = typeof objet\?\.code === "string" \? objet\.code : undefined/);
});

test("le navigateur reconnait le code, demande confirmation puis rejoue la requete", async () => {
  const client = await lire("../components/admin/step-up.ts");
  assert.match(client, /reponse\.status !== 428/);
  assert.match(client, /fetch\(entree, \{ \.\.\.init, headers \}\)/);
  assert.match(client, /CODE_PHRASE_SECURITE_A_CONFIGURER/);
  assert.match(client, /\/api\/admin\/security-phrase/);
  assert.match(client, /encoderPhraseSecurite/);
  assert.doesNotMatch(client, /TOTP|authenticator|six chiffres/);
});

test("les actions sensibles utilisent le dialogue de code personnel", async () => {
  const connexion = await lire("../components/admin-login-form.tsx");
  const actions = await lire("../components/admin/reauthentification.tsx");
  const styles = await lire("../components/admin/reauthentification.module.css");

  assert.match(connexion, /auth-login-step--email-link/);
  assert.doesNotMatch(connexion, /CodeSegmente|code personnel/);
  assert.match(actions, /ÉTAPE 2 · CODE PERSONNEL/);
  assert.match(actions, /Ce code personnel confirme les actions sensibles/);
  assert.doesNotMatch(actions, /TOTP|authenticator|longueur=\{6\}/);
  assert.match(actions, /import \{ createPortal \} from "react-dom"/);
  assert.equal((actions.match(/return createPortal\(/g) ?? []).length, 1);
  assert.equal((actions.match(/document\.body,/g) ?? []).length, 1);
  assert.match(styles, /\.overlay\s*\{[^}]*z-index:\s*1400/s);
});

test("le code personnel utilise une saisie masquée de huit caractères", async () => {
  const actions = await lire("../components/admin/reauthentification.tsx");
  const stylesCases = await lire("../components/admin/code-segmente.module.css");
  const codeSegmente = await lire("../components/admin/code-segmente.tsx");

  assert.match(actions, /<CodeSegmente/);
  assert.match(actions, /label="Saisissez votre code personnel dans les huit cases du terminal"/);
  assert.doesNotMatch(actions, /longueur=\{6\}/);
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
  assert.match(actions, /champPrincipal\.current \?\? elements\[0\] \?\? dialogue/);
  assert.match(actions, /Ce code personnel confirme les actions sensibles/);
  assert.doesNotMatch(actions, /TOTP/);
  assert.match(stylesCases, /@keyframes code-case-pulse/);
});

test("le dialogue du code personnel reste sobre et sans matrice animée", async () => {
  const pageConnexion = await lire("../app/connexion/page.tsx");
  const dialogue = await lire("../components/admin/reauthentification.tsx");
  const styles = await lire("../components/admin/reauthentification.module.css");
  const stylesConnexion = await lire("../app/cockpit-design.css");
  const stylesCases = await lire("../components/admin/code-segmente.module.css");

  assert.doesNotMatch(pageConnexion, /SecurityMatrix/);
  assert.match(dialogue, /ÉTAPE 2 · CODE PERSONNEL/);
  assert.doesNotMatch(dialogue, /TOTP|authenticator/);
  assert.doesNotMatch(dialogue, /SecurityMatrix|security-matrix/);
  assert.doesNotMatch(styles, /matrix-circuit-(?:pulse|flow)/);
  assert.match(styles, /\.overlay\s*\{[^}]*background:\s*var\(--fond\);[^}]*backdrop-filter:\s*none;/s);
  assert.match(stylesConnexion, /main\.auth-shell\.auth-shell--security::after,[\s\S]*?display:\s*none;/);
  assert.doesNotMatch(stylesConnexion, /security-circuit-flow/);
  assert.match(stylesCases, /\.champ\[data-variante="matrix"\] \.cases > span/);
  assert.ok(stylesCases.lastIndexOf(".champ:focus-within .cases > span {") < stylesCases.lastIndexOf(".champ[data-variante=\"matrix\"]:focus-within"));
});

test("l’inscription est unique et la récupération exige un autre administrateur", async () => {
  const route = await lire("../app/api/admin/security-phrase/route.ts");
  assert.match(route, /export async function GET/);
  assert.match(route, /export async function POST/);
  assert.match(route, /export async function PATCH/);
  assert.match(route, /proxyAdmin\(request, \{ chemin: "\/v1\/admin\/security-phrase" \}\)/);
  assert.doesNotMatch(route, /export async function PUT/);
  assert.doesNotMatch(route, /admin_security_phrases|getAdminClient|phrase_hash/);

  // L'unicite (409), le remplacement verifie et le deverrouillage sont dans
  // mgs-vps ; la console ne relaie plus aucune empreinte.
  const reset = await lire("../app/api/admin/security-phrase/reset/route.ts");
  assert.match(reset, /requirePlatformPermission\(request, "platform_admins\.manage"\)/);
  assert.match(reset, /proxyAdmin\(request, \{ chemin: "\/v1\/admin\/security-phrase\/reset" \}\)/);
  assert.doesNotMatch(reset, /corps\.data\.email|phrase_hash|deverrouiller_compte_admin|getAdminClient/);

  const tableauDeBord = await lire("../components/admin-dashboard.tsx");
  assert.match(tableauDeBord, /<DialoguePhraseSecurite ownerAccount=\{dashboard\.admin_compte_proprietaire\}/);
  assert.doesNotMatch(tableauDeBord, /philippefaizsanon@gmail\.com/);
  const routeTableauDeBord = await lire("../app/api/admin/route.ts");
  // Le service calcule `admin_compte_proprietaire` à partir de son propre
  // registre ; la console ne compare plus l'adresse à une constante locale.
  assert.match(routeTableauDeBord, /proxyAdmin/);
  assert.doesNotMatch(routeTableauDeBord, /ADMIN_PROPRIETAIRE_EMAIL|admin_compte_proprietaire/);
  assert.doesNotMatch(tableauDeBord, /demanderReauthentification|onReinitialiserPhrase/);
  assert.match(tableauDeBord, /onConfigurerCode=\{configurerCodeSecurite\}/);
  const registre = await lire("../components/admin-registre.tsx");
  assert.match(registre, /\/api\/admin\/security-phrase\/reset/);
  assert.match(registre, /Nouveau code personnel/);
  assert.match(registre, /Confirmer le nouveau code/);
  assert.match(registre, /fetchAvecReauthentification/);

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

test("le code personnel remplace TOTP pour les actions sensibles", async () => {
  const code = await lire("../lib/admin-security-phrase.ts");
  assert.match(code, /ADMIN_PROPRIETAIRE_EMAIL = "philippefaizsanon@gmail\.com"/);
  const route = await lire("../app/api/admin/security-phrase/route.ts");
  assert.match(route, /chemin: "\/v1\/admin\/security-phrase"/);
  const menu = await lire("../components/admin/menu-compte.tsx");
  assert.match(menu, /Votre code personnel confirme les actions sensibles/);
  assert.match(menu, /Code personnel à configurer pour les actions sensibles/);
  assert.doesNotMatch(menu, /TOTP|authenticator|Réinitialiser/);
  const dialogue = await lire("../components/admin/reauthentification.tsx");
  assert.doesNotMatch(dialogue, /TOTP|authenticator/);
  const authenticator = await lire("../app/api/admin/authenticator/route.ts").catch(() => null);
  assert.equal(authenticator, null);
});

test("le propriétaire fondateur ne peut être retiré ni rétrogradé", async () => {
  // L'invariant est tenu par `mgs-vps` (compte fondateur, anciennete, dernier
  // proprietaire). La console relaie sans reecrire la regle.
  const route = await lire("../app/api/admin/registre/route.ts");
  assert.match(route, /\/v1\/admin\/platform-admins/);
  assert.doesNotMatch(route, /getAdminClient|@supabase|modifier_registre_admin/);
  const ui = await lire("../components/admin-registre.tsx");
  assert.match(ui, /philippefaizsanon@gmail\.com/);
  assert.match(ui, /Propriétaire fondateur protégé/);
  const migration = await lire("../supabase/migrations/202611020004_proprietaire_et_code_maitre_admin.sql");
  assert.match(migration, /before update or delete on public\.platform_admins/);
});

test("les mutations critiques passent toutes par la garde du code personnel", async () => {
  const attendus = new Map([
    ["../app/api/admin/registre/route.ts", 3],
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

  // La rotation des identifiants est portée : mgs-vps exige une session
  // fraîche (10 minutes), le code personnel (428) et journalise lui-même
  // l'opération. La console vérifie le code avant le relais et ne manipule
  // plus la phrase de sécurité ni la clé de service Supabase.
  const rotation = await lire("../app/api/admin/sites/credential/route.ts");
  assert.match(rotation, /proxyAdmin\(request, \{ chemin: "\/v1\/admin\/sites\/credential" \}\)/);
  assert.match(rotation, /await exigerReauthentification\(request, authorization\.email\)/);
  assert.doesNotMatch(rotation, /journaliserAction|getAdminClient|@supabase/);

  const code = await lire("../app/api/admin/sites/[siteId]/code/route.ts");
  // Editeur non porte par mgs-vps : la route refuse en 501 apres les
  // controles de role, sans consommer le code personnel.
  assert.equal((code.match(/await exigerCodePersonnel\(request, authorization\.email\)/g) ?? []).length, 0);
  assert.match(code, /status: 501/);
  assert.match(code, /FONCTION_NON_PORTEE/);
  const archivage = await lire("../app/api/admin/sites/archive/route.ts");
  assert.match(archivage, /await exigerReauthentification\(request, authorization\.email\)/);
});

test("les gestes critiques agence et vitrine gardent le step-up ; les gestes courants non", async () => {
  // Rupture assumee (objectif 2026-11 « les boutons agissent sans code,
  // sauf pour les actions destructrices ») : un message a un client et le
  // transfert d'une demande a l'agence sont des gestes courants — un clic,
  // sans code. Les gestes critiques (config agence, restauration d'une
  // version publiee, publication de medias officiels) gardent le code.
  // La publication de la vitrine a rejoint ce groupe : `mgs-vps` l'exige
  // (428 sans code), la console pre-verifie donc avant le relais ; le
  // brouillon et son abandon restent sans code, comme l'API (session
  // fraiche seule pour l'abandon). L'envoi d'une image a rejoint ce
  // dernier groupe cote console : la route pre-verifie le code avant le
  // relais, comme la suppression, au lieu de laisser l'API repondre 428
  // apres le televersement des octets (le rejeu client est inchange).
  const attentes = new Map([
    ["../app/api/admin/agency/config/route.ts", /exigerReauthentification\(request, authorization\.email\)/],
    ["../app/api/admin/agency/vitrine/historique/route.ts", /exigerReauthentification\(request, authorization\.email\)/],
    ["../app/api/admin/agency/vitrine/medias/route.ts", /exigerReauthentification\(request, authorization\.email\)/],
    ["../app/api/admin/agency/vitrine/media/route.ts", /exigerReauthentification\(request, authorization\.email\)/],
  ]);
  for (const [chemin, garde] of attentes) {
    assert.match(await lire(chemin), garde, chemin);
  }
  for (const chemin of [
    "../app/api/admin/agency/demandes/[id]/messages/route.ts",
    "../app/api/admin/leads/convert/route.ts",
  ]) {
    assert.doesNotMatch(await lire(chemin), /exig\w*CodePersonnel|exigerReauthentification/, chemin);
  }
  // Vitrine : seule la publication (POST) est gardee ; le brouillon
  // (PATCH), l'abandon (DELETE) et la lecture restent sans code.
  const routeVitrine = await lire("../app/api/admin/agency/vitrine/route.ts");
  const segmentVitrine = (methode) => {
    const debut = routeVitrine.indexOf(`export async function ${methode}(`);
    const suivantes = ["GET", "POST", "PATCH", "DELETE"]
      .map((autre) => routeVitrine.indexOf(`export async function ${autre}(`, debut + 1))
      .filter((position) => position !== -1);
    return routeVitrine.slice(debut, suivantes.length > 0 ? Math.min(...suivantes) : routeVitrine.length);
  };
  assert.match(segmentVitrine("POST"), /await exigerReauthentification\(request, authorization\.email\)/);
  assert.doesNotMatch(segmentVitrine("PATCH"), /exigerReauthentification/);
  assert.doesNotMatch(segmentVitrine("DELETE"), /exigerReauthentification/);
  assert.doesNotMatch(segmentVitrine("GET"), /exigerReauthentification/);

  const configuration = await lire("../components/admin-agency-config.tsx");
  assert.match(configuration, /fetchAvecReauthentification\(URL_CONFIG/);
  const messages = await lire("../components/admin-agency-messages.tsx");
  assert.match(messages, /fetchAvecReauthentification\(`\/api\/admin\/agency\/demandes/);
  const vitrine = await lire("../components/admin-vitrine.tsx");
  assert.match(vitrine, /fetchAvecReauthentification\(URL_MEDIAS/);
  assert.match(vitrine, /fetchAvecReauthentification\(URL_MEDIA/);
  assert.match(vitrine, /fetchAvecReauthentification\(URL_VITRINE/);
});

test("la mise à jour du suivi des dossiers agit en un clic", async () => {
  // Rupture assumee (objectif 2026-11) : changer l'etat de suivi
  // (« a faire », « en cours »…) est un geste de consultation courant.
  const route = await lire("../app/api/admin/suivi/route.ts");
  assert.doesNotMatch(route, /exigerCodePersonnel|exigerReauthentification/);

  const composant = await lire("../components/admin/suivi-dossiers.tsx");
  assert.match(composant, /fetchAvecReauthentification\("\/api\/admin\/suivi"/);
});

test("les modifications de notifications agissent en un clic", async () => {
  // Rupture assumee (objectif 2026-11) : marquer lu et ajuster les
  // preferences de la cloche sont des gestes courants. Le service ne renvoie
  // jamais de 428 sur ces routes : aucun code personnel n'est demande, la
  // session panel et le second facteur suffisent, honnetement affiche.
  const route = await lire("../app/api/admin/notifications/route.ts");
  assert.doesNotMatch(route, /exigerCodePersonnel|exigerReauthentification/);

  const composant = await lire("../components/admin/centre-notifications.tsx");
  assert.equal(
    (composant.match(/fetchAvecReauthentification\("\/api\/admin\/notifications"/g) ?? []).length,
    0,
  );
  // Trois PATCH au meme relais : preferences, marquage explicite, et le
  // marquage silencieux a l'ouverture d'une alerte (correctif parcours).
  assert.equal(
    (composant.match(/fetch\("\/api\/admin\/notifications", \{\s*\n\s*method: "PATCH"/g) ?? []).length,
    3,
  );
  assert.doesNotMatch(composant, /Voir la PR|notification\.url/);
});

test("les decisions d'argent passent toutes par la confirmation recente", async () => {
  // La route generique porte deux ecritures possibles — creation et
  // modification — et la garde doit etre posee sur les deux : un abonnement
  // s'ouvre par POST et se resilie par PATCH.
  const tableauDeBord = await lire("../app/api/admin/route.ts");
  // Les décisions d'argent du tableau de bord (abonnement, facture, offre)
  // sont gardées par `mgs-vps` avec le diagnostic destructeur et une session
  // fraîche. La console relaie sans pouvoir retirer la confirmation.
  assert.match(tableauDeBord, /proxyAdmin/);
  assert.doesNotMatch(tableauDeBord, /exigerReauthentification|diagnostiquerActionDestructrice|exigerCodePersonnel/);

  // La creation/modification des formules est relayee : mgs-vps tient le
  // catalogue, la console garde la confirmation par code avant le relais.
  const formules = await lire("../app/api/admin/agency/formules/route.ts");
  assert.match(formules, /exigerReauthentification\(request, authorization\.email\)/);
  assert.match(formules, /proxyAdmin\(request, \{ chemin: "\/v1\/admin\/agency\/formules" \}\)/);
  assert.doesNotMatch(formules, /getAdminClient|billing_plans|journaliserAction/);

  // L'emission et l'encaissement sont relayes : mgs-vps applique la
  // permission, la session fraiche puis `exigerCodePersonnel` dans la meme
  // requete, avant toute ecriture, et la console verifie le code avant le
  // relais pour que le dialogue s'ouvre sur le 428 local.
  const relayees = new Map([
    ["../app/api/admin/agency/contrats/[id]/facture/route.ts", /\/v1\/admin\/agency\/contrats\/\$\{encodeURIComponent\(id\)\}\/facture/],
    ["../app/api/admin/agency/factures/[id]/route.ts", /\/v1\/admin\/agency\/factures\/\$\{encodeURIComponent\(id\)\}/],
  ]);
  for (const [chemin, motif] of relayees) {
    const code = await lire(chemin);
    assert.match(code, /proxyAdmin/, chemin);
    assert.match(code, motif, chemin);
    assert.match(code, /await exigerReauthentification\(request, authorization\.email\)/, chemin);
    assert.doesNotMatch(code, /getAdminClient|journaliserAction/, chemin);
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

  // Valider ou rejeter une preuve est un acte comptable : la route exige le
  // code personnel, donc l'ecran doit passer par le rejeu et savoir qu'un
  // dialogue ferme sans code n'est pas une erreur.
  const preuves = await lire("../components/admin-preuves-paiement.tsx");
  assert.equal(
    (preuves.match(/fetchAvecReauthentification\(`\/api\/admin\/agency\/facturation\/preuves\/\$\{p\.id\}`/g) ?? []).length,
    2,
  );
  // Trois rejeux : valider, rejeter et enregistrer au comptoir.
  assert.equal((preuves.match(/estAnnulationStepUp\(reponse\)/g) ?? []).length, 3);

  const routePreuves = await lire("../app/api/admin/agency/facturation/preuves/[id]/route.ts");
  assert.match(routePreuves, /exigerReauthentification\(request, authorization\.email\)/);
  assert.match(routePreuves, /proxyAdmin\(request, \{/);
  assert.doesNotMatch(routePreuves, /getAdminClient|journaliserAction|encaisserFacture/);
});

test("les devis et les actions de demande qui engagent un montant sont couverts", async () => {
  const devis = await lire("../app/api/admin/agency/devis/route.ts");
  assert.match(devis, /proxyAdmin/);
  assert.match(devis, /await exigerReauthentification\(request, authorization\.email\)/);
  assert.doesNotMatch(devis, /getAdminClient|journaliserAction/);

  const devisUnitaire = await lire("../app/api/admin/agency/devis/[id]/route.ts");
  assert.match(devisUnitaire, /proxyAdmin/);
  // Envoi (PATCH) et decision (POST) : deux gardes avant le relais, la
  // lecture (GET) reste sans code.
  assert.ok(
    (devisUnitaire.match(/await exigerReauthentification\(request, authorization\.email\)/g) ?? []).length >= 2,
    "devis[id] doit garder l'envoi et la decision",
  );
  assert.doesNotMatch(devisUnitaire, /getAdminClient|journaliserAction/);
  // Envoyer un devis et enregistrer une decision restent des actes d'argent :
  // `mgs-vps` les garde par le code personnel dans `exigerEcriture`, la
  // console verifie le code avant le relais.
  assert.match(devisUnitaire, /\/v1\/admin\/agency\/devis\/\$\{encodeURIComponent\(id\)\}/);

  for (const chemin of [
    "../app/api/admin/agency/requests/route.ts",
    "../app/api/admin/agency/requests/[id]/route.ts",
  ]) {
    const code = await lire(chemin);
    assert.match(code, /actionEngageUnMontant\(action\)/, chemin);
    assert.match(code, /await exigerReauthentification\(request, authorization\.email\)/, chemin);
    // Rupture assumee (objectif 2026-11) : hors engagement de montant
    // (chiffrer, accepter, marquer payee), le geste agit en un clic.
    assert.doesNotMatch(code, /exig\w*CodePersonnel\(request, authorization\.email\)/, chemin);
  }

  // Le retrait d'un administrateur et les suppressions destructrices sont
  // gardés par `mgs-vps` ; la route racine de la console relaie DELETE vers
  // mgs (sans DELETE, le tableau de bord recevait 405 sur les suppressions
  // de devis/lead/ticket). Le step-up reste côté mgs, pas dans la console.
  const suppression = await lire("../app/api/admin/route.ts");
  assert.match(suppression, /export async function DELETE\(request: Request\) \{[\s\S]{0,300}proxyAdmin\(request, \{ chemin: "\/v1\/admin" \}\)/);
  assert.doesNotMatch(suppression, /exigerReauthentification/);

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
  // Trois appels securises subsistent : liaison de depot, enregistrement
  // de fichier et enregistrement du lot (`code/file`) ; les anciennes
  // actions POST refusent sans appel.
  assert.equal((editeur.match(/fetchEditeurSecurise\(/g) ?? []).length, 3);
  assert.equal((editeur.match(/fetchAvecReauthentification\(/g) ?? []).length, 1);

  const tableauDeBord = await lire("../components/admin-dashboard.tsx");
  assert.match(tableauDeBord, /fetchAvecReauthentification\(chemin/);
  assert.doesNotMatch(tableauDeBord, /DialogueReauthentification/);
  assert.match(tableauDeBord, /onModifierPhrase=\{modifierPhraseSecurite\}/);
});
