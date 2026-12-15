import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";

import {
  libelleDateCreationEspace,
  libellePrefixeResponsable,
  libelleStatutSiteLie,
  TITRE_DATE_CREATION_ESPACE,
  TITRE_STATUT_COMPTE_ESPACE,
  TITRE_STATUT_SITE_LIE,
  TITRE_SUIVI_INTERNE_DOSSIER,
} from "../lib/espaces-libelles.ts";
import {
  doitRedemanderCodeApresRefus,
  ESSAIS_VERIFICATION_CODE_MAX,
  estRefusVerificationCodeEcriture,
  MESSAGE_CODE_CONFIRME_EDITEUR,
  MESSAGE_REFUS_VERIFICATION_DEFAUT,
  messageInitialApresRefus,
} from "../lib/editeur-code-verification.ts";
import {
  CODE_PHRASE_SECURITE_INCORRECTE,
  CODE_SESSION_NON_FRAICHE,
  estSessionNonFraiche,
} from "../lib/admin-step-up-partage.ts";

const lire = (chemin) => readFileSync(new URL(`../${chemin}`, import.meta.url), "utf8");

/* ------------------------------------------------------------------ */
/* A. Cartes et lignes Espaces : chaque signal nomme ce qu'il mesure   */
/* ------------------------------------------------------------------ */

test("espaces : le prefixe du responsable suit le role reel, sans l'inventer", () => {
  assert.equal(libellePrefixeResponsable("membre"), "Premier membre rattaché");
  assert.equal(libellePrefixeResponsable("customer"), "Premier membre rattaché");
  assert.equal(libellePrefixeResponsable("admin"), "Responsable");
  assert.equal(libellePrefixeResponsable("proprietaire"), "Responsable");
  assert.equal(libellePrefixeResponsable("owner"), "Responsable");
  assert.equal(libellePrefixeResponsable(null), "Responsable");
  assert.equal(libellePrefixeResponsable(undefined), "Responsable");
  assert.equal(libellePrefixeResponsable(""), "Responsable");
});

test("espaces : le statut d'un site lie est traduit, l'inconnu reste affiche", () => {
  assert.equal(libelleStatutSiteLie("active"), "Actif");
  assert.equal(libelleStatutSiteLie("suspended"), "Suspendu");
  assert.equal(libelleStatutSiteLie("  active  "), "Actif");
  assert.equal(libelleStatutSiteLie("bizarre"), "bizarre");
  assert.equal(libelleStatutSiteLie(""), null);
  assert.equal(libelleStatutSiteLie(null), null);
  assert.equal(libelleStatutSiteLie(undefined), null);
});

test("espaces : la date de creation est prefixee, une date absente reste telle quelle", () => {
  assert.equal(libelleDateCreationEspace("28 sept. 2026, 16:24"), "Créé le 28 sept. 2026, 16:24");
  assert.equal(libelleDateCreationEspace("Jamais"), "Jamais");
  assert.equal(libelleDateCreationEspace(""), "—");
});

test("espaces : les titres distinguent compte espace, site lie et suivi interne", () => {
  assert.equal(TITRE_STATUT_COMPTE_ESPACE, "Statut du compte espace");
  assert.equal(TITRE_STATUT_SITE_LIE, "Statut du site");
  assert.equal(TITRE_DATE_CREATION_ESPACE, "Date de création de l’espace");
  assert.equal(
    TITRE_SUIVI_INTERNE_DOSSIER,
    "Statut de travail de l’équipe — ne dépend pas de la connexion du client",
  );
});

test("espaces : la liste utilise les libelles traduits et l'aide de suivi, sans valeurs brutes", () => {
  const liste = lire("components/admin/liste-espaces.tsx");
  const affichage = lire("components/admin/affichage.tsx");
  const suivi = lire("components/admin/suivi-dossiers.tsx");

  // Statut tenant : badge traduit existant, titre explicite, jamais la valeur brute.
  assert.match(affichage, /title=\{TITRE_STATUT_COMPTE_ESPACE\}/);
  assert.match(liste, /\{etatEspaceBadge\(espace\.status\)\}/);
  // Statut du site lie : traduit par le helper, titre distinct du compte espace.
  assert.match(liste, /const statut = libelleStatutSiteLie\(site\.status\);/);
  assert.match(liste, /title=\{TITRE_STATUT_SITE_LIE\}/);
  assert.doesNotMatch(liste, /const statut = typeof site\.status/);
  // Date prefixee devant la valeur affichee, titre de creation de l'espace.
  assert.match(liste, /title=\{TITRE_DATE_CREATION_ESPACE\}/);
  assert.match(liste, /libelleDateCreationEspace\(displayDate\(espace\.created_at\)\)/);
  // Responsable : prefixe selon le role deja present dans le payload.
  assert.match(liste, /libellePrefixeResponsable\(responsable\.role\)/);
  // Suivi interne : libelle renomme, titre au survol et aide visible sur les espaces.
  assert.match(suivi, /\{LIBELLE_SUIVI_INTERNE_DOSSIER\}/);
  assert.match(suivi, /title=\{TITRE_SUIVI_INTERNE_DOSSIER\}/);
  assert.doesNotMatch(suivi, /<span>Suivi du dossier<\/span>/);
  assert.match(liste, /aide=\{TITRE_SUIVI_INTERNE_DOSSIER\}/);
  // Les valeurs et le selecteur restent inchanges.
  assert.match(suivi, /a_faire.*À faire/);
  assert.match(suivi, /en_cours.*En cours/);
  assert.match(suivi, /termine.*Terminé/);
});

/* ------------------------------------------------------------------ */
/* B. Code personnel de l'editeur : verification immediate             */
/* ------------------------------------------------------------------ */

test("editeur : la re-demande apres refus est bornee a trois essais de preparation", () => {
  assert.equal(ESSAIS_VERIFICATION_CODE_MAX, 3);
  assert.equal(doitRedemanderCodeApresRefus(1), true);
  assert.equal(doitRedemanderCodeApresRefus(2), true);
  assert.equal(doitRedemanderCodeApresRefus(3), false);
  assert.equal(doitRedemanderCodeApresRefus(4), false);
  assert.equal(doitRedemanderCodeApresRefus(0), false);
  assert.equal(doitRedemanderCodeApresRefus(1, 1), false);
});

test("editeur : le message initial conserve le texte du serveur, avec repli explicite", () => {
  const refuse = "Code personnel incorrect.";
  assert.equal(messageInitialApresRefus(refuse), refuse);
  assert.equal(messageInitialApresRefus(`  ${refuse}  `), refuse);
  assert.equal(messageInitialApresRefus(""), MESSAGE_REFUS_VERIFICATION_DEFAUT);
  assert.equal(messageInitialApresRefus(null), MESSAGE_REFUS_VERIFICATION_DEFAUT);
  assert.equal(messageInitialApresRefus(undefined), MESSAGE_REFUS_VERIFICATION_DEFAUT);
  assert.equal(MESSAGE_CODE_CONFIRME_EDITEUR, "Code personnel confirmé — vous pouvez enregistrer.");
});

test("editeur : le 403 du code incorrect et celui de la session non fraiche basculent dans la banniere dediee", () => {
  assert.equal(estRefusVerificationCodeEcriture(403, CODE_PHRASE_SECURITE_INCORRECTE), true);
  assert.equal(estRefusVerificationCodeEcriture(403, null), true);
  assert.equal(estRefusVerificationCodeEcriture(403, undefined), true);
  assert.equal(estRefusVerificationCodeEcriture(403, "AUTRE_CODE"), false);
  assert.equal(estRefusVerificationCodeEcriture(500, CODE_PHRASE_SECURITE_INCORRECTE), false);
  assert.equal(estRefusVerificationCodeEcriture(200, null), false);
  // Session ouverte depuis plus de dix minutes : refus explicite des
  // ecritures sensibles (403 SESSION_NON_FRAICHE), meme banniere dediee.
  assert.equal(CODE_SESSION_NON_FRAICHE, "SESSION_NON_FRAICHE");
  assert.equal(estRefusVerificationCodeEcriture(403, CODE_SESSION_NON_FRAICHE), true);
  assert.equal(estRefusVerificationCodeEcriture(401, CODE_SESSION_NON_FRAICHE), false);
  assert.equal(estRefusVerificationCodeEcriture(500, CODE_SESSION_NON_FRAICHE), false);
});

test("session non fraiche : seul le 403 SESSION_NON_FRAICHE est reconnu, jamais un 403 nu", () => {
  assert.equal(estSessionNonFraiche(403, CODE_SESSION_NON_FRAICHE), true);
  assert.equal(estSessionNonFraiche(403, CODE_PHRASE_SECURITE_INCORRECTE), false);
  assert.equal(estSessionNonFraiche(403, null), false);
  assert.equal(estSessionNonFraiche(403, undefined), false);
  assert.equal(estSessionNonFraiche(403, "AUTRE_CODE"), false);
  assert.equal(estSessionNonFraiche(500, CODE_SESSION_NON_FRAICHE), false);
  assert.equal(estSessionNonFraiche(200, CODE_SESSION_NON_FRAICHE), false);
});

test("editeur : la preparation verifie avant l'acces pret, rouvre avec erreur, puis abandonne en banniere", () => {
  const editeur = lire("components/admin/editeur-code.tsx");
  const reauth = lire("components/admin/reauthentification.tsx");
  const stepUp = lire("components/admin/step-up.ts");

  // Verification effective via le relais console dedie, en-tete encode comme les ecritures gardees.
  assert.match(editeur, /async function verifierCodePersonnelEditeur\(phrase: string\)/);
  assert.match(editeur, /fetch\("\/api\/admin\/security-phrase\/verifier"/);
  assert.match(editeur, /"x-admin-security-phrase": encoderPhraseSecurite\(phrase\)/);
  // La verification precede l'ouverture de l'acces en ecriture.
  const appelVerification = editeur.indexOf("await verifierCodePersonnelEditeur(phraseSaisie)");
  const accesPret = editeur.indexOf("setAccesEcriturePret(true)", appelVerification);
  assert.ok(appelVerification > 0 && accesPret > appelVerification);
  // Boucle bornee par le helper pur, reouverture avec le message dans la boite.
  assert.match(editeur, /essai <= ESSAIS_VERIFICATION_CODE_MAX/);
  assert.match(editeur, /demanderPhraseSecurite\(messageInitial\)/);
  assert.match(editeur, /messageInitial = messageInitialApresRefus\(refus\)/);
  assert.match(editeur, /doitRedemanderCodeApresRefus\(essai\)/);
  // Abandon propre : le refus part en erreur d'acces affichee en banniere editeur.
  assert.match(editeur, /throw new Error\(messageInitialApresRefus\(dernierRefus\)\)/);
  // Succes explicite visible plutot qu'une disparition silencieuse.
  assert.match(editeur, /setSucces\(MESSAGE_CODE_CONFIRME_EDITEUR\)/);
  // Le demandeur accepte un message initial optionnel sans casser ses autres appelants.
  assert.match(stepUp, /export async function demanderPhraseSecurite\(messageInitial\?: string\)/);
  assert.match(stepUp, /demandeurPhraseActif\("saisir", messageInitial\)/);
  assert.match(reauth, /setErreur\(messageInitial \?\? null\)/);
  // Le flux generique 428 -> boite -> rejeu reste en place pour les autres actions.
  assert.match(stepUp, /export async function fetchAvecReauthentification\(/);
  assert.match(stepUp, /reponse\.status !== 428/);
  // Aucun code personnel n'est journalise par ces parcours.
  assert.doesNotMatch(editeur, /console\.(log|warn|error|info)[^\n]*phrase/i);
});

test("editeur : le relais de verification passe par la garde partagee, aucun nouvel endpoint mgs", () => {
  const relais = lire("app/api/admin/security-phrase/verifier/route.ts");
  const garde = lire("lib/admin-step-up-http.ts");
  assert.match(relais, /requirePlatformPermission\(request, "dashboard\.view"\)/);
  assert.match(relais, /await exigerCodePersonnel\(request, authorization\.email\)/);
  assert.match(relais, /export async function POST/);
  assert.doesNotMatch(relais, /proxyAdmin\([^)]*\/v1\/admin\/security-phrase\/verifier/);
  assert.doesNotMatch(relais, /getAdminClient|supabase|failed_attempts|locked_until/);
  // La garde partagee continue de poster vers la verification mgs existante.
  assert.match(garde, /appelMgs\("\/v1\/admin\/security-phrase\/verifier"/);
});

test("editeur : un refus du code a l'ecriture s'affiche en banniere dediee du chrome", () => {
  const editeur = lire("components/admin/editeur-code.tsx");
  assert.match(editeur, /estRefusVerificationCodeEcriture\(response\.status, codeErreur\)/);
  assert.match(editeur, /setErreurVerificationEcriture\(\s*codeErreur === CODE_SESSION_NON_FRAICHE \? MESSAGE_SESSION_EXPIREE : texteErreur/);
  assert.match(
    editeur,
    /erreurVerificationEcriture && \([\s\S]*?className=\{styles\.erreurPhrase\} role="alert"[\s\S]*?\{erreurVerificationEcriture\}/,
  );
  // La tentative suivante repart d'une banniere propre.
  assert.match(editeur, /setErreurVerificationEcriture\(null\)/);
  // Session non fraiche a l'ecriture : la banniere affiche la phrase guidee
  // de reconnexion existante plutot que le texte serveur brut, avec le lien.
  assert.match(editeur, /erreurVerificationEcriture === MESSAGE_SESSION_EXPIREE/);
  assert.match(editeur, /href="\/connexion"/);
  assert.match(editeur, /Se reconnecter/);
});

test("editeur : les puces remplies en mode saisir gardent un contraste fort dans les deux themes", () => {
  const reauthStyles = lire("components/admin/reauthentification.module.css");
  const casesStyles = lire("components/admin/code-segmente.module.css");

  // Override scope au mode saisir uniquement, encre pleine plutot qu'or texte.
  assert.match(
    reauthStyles,
    /\.boite\[data-mode="saisir"\] \[data-variante="matrix"\][^}]*\[data-etat="remplie"\][^}]*color:\s*var\(--ink\);/s,
  );
  assert.match(
    reauthStyles,
    /\.boite\[data-mode="saisir"\][^}]*\[data-etat="remplie"\][^}]*font-weight:\s*700;/s,
  );
  // Le bloc matrix epingle de code-segmente reste intact : jeton terminal et ordre de bloc.
  assert.match(casesStyles, /--terminal-orange:\s*#ff7900/);
  assert.match(casesStyles, /@keyframes curseur-terminal/);
  assert.ok(
    casesStyles.lastIndexOf(".champ:focus-within .cases > span {") <
      casesStyles.lastIndexOf('.champ[data-variante="matrix"]:focus-within'),
  );
});
