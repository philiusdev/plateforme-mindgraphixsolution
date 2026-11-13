import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";

const routeCode = readFileSync(
  new URL("../app/api/admin/sites/[siteId]/code/route.ts", import.meta.url),
  "utf8",
);
const routeCodeIA = readFileSync(
  new URL("../app/api/admin/sites/[siteId]/ai/route.ts", import.meta.url),
  "utf8",
);
const routeAssistant = readFileSync(
  new URL("../app/api/admin/sites/[siteId]/assistant/route.ts", import.meta.url),
  "utf8",
);
const routeIntegrations = readFileSync(
  new URL("../app/api/admin/sites/integrations/route.ts", import.meta.url),
  "utf8",
);
const routeOverview = readFileSync(
  new URL("../app/api/admin/sites/[siteId]/overview/route.ts", import.meta.url),
  "utf8",
);
const ficheSite = readFileSync(new URL("../components/admin/fiche-site.tsx", import.meta.url), "utf8");
const editeur = readFileSync(new URL("../components/admin/editeur-code.tsx", import.meta.url), "utf8");
const editeurStyles = readFileSync(new URL("../components/admin/editeur-code.module.css", import.meta.url), "utf8");
const reauthStyles = readFileSync(new URL("../components/admin/reauthentification.module.css", import.meta.url), "utf8");
const chargementConsole = readFileSync(new URL("../components/ui/chargement-console.tsx", import.meta.url), "utf8");
const stylesGlobaux = readFileSync(new URL("../app/globals.css", import.meta.url), "utf8");

test("la lecture du code exige development.view et github.view", () => {
  assert.match(routeCode, /export async function GET/);
  assert.match(routeCode, /requirePlatformPermission\(request, "development\.view"\)/);
  assert.match(routeCode, /roleAutorisePermission\(authorization\.role, "github\.view"\)/);
});

test("l’éditeur est monté au-dessus du tiroir de fiche dans le portail global", () => {
  assert.match(editeur, /import \{ createPortal \} from "react-dom"/);
  assert.match(editeur, /const portailDisponible = useSyncExternalStore\(/);
  assert.match(editeur, /return createPortal\([\s\S]*document\.body/);
});

test("l’assistant IA est intégré à l’éditeur sans appliquer ni enregistrer seul les propositions", () => {
  assert.match(editeur, /Assistant IA/);
  assert.match(editeur, /aria-controls="assistant-code-panel"/);
  assert.match(editeur, /useState<"selection" \| "repository">\("repository"\)/);
  assert.match(editeur, /Analyser tout le dépôt/);
  assert.match(routeAssistant, /scope: z\.enum\(\["selection", "repository"\]\)/);
  assert.match(routeAssistant, /const MODIFICATIONS_MAX = 10/);
  assert.match(editeur, /Générer une proposition/);
  assert.match(editeur, /Avant/);
  assert.match(editeur, /Après · aperçu non appliqué/);
  assert.match(editeur, /Appliquer au brouillon/);
  assert.doesNotMatch(editeur, /setClesIA|apiKey:|Collez votre clé API ici/);
  assert.match(editeur, /Aucune clé API ne peut être saisie dans le navigateur/);
  assert.match(editeur, /appliquerPropositionIA/);
  assert.match(editeur, /Elle n’est pas encore enregistrée sur GitHub/);
  assert.match(editeur, /propositionPerimee/);
  assert.match(editeurStyles, /\.comparaisonIA\s*\{[^}]*grid-template-columns:\s*repeat\(2/s);
});

test("l’assistant IA utilise uniquement les clés serveur et protège l’accès au dépôt", () => {
  assert.match(routeCodeIA, /requirePlatformPermission\(request, "development\.edit"\)/);
  assert.match(routeCodeIA, /roleAutorisePermission\(authorization\.role, "github\.manage"\)/);
  assert.match(routeCodeIA, /MGS_ANTHROPIC_API_KEY/);
  assert.match(routeCodeIA, /MGS_GEMINI_API_KEY/);
  for (const route of [routeCodeIA, routeAssistant]) {
    assert.match(route, /const key = keyServeur/);
    assert.match(route, /}\)\.strict\(\)/);
    assert.doesNotMatch(route, /apiKey: z\.string|keyServeur \|\| apiKey|key_source/);
  }
  assert.doesNotMatch(routeCodeIA, /NEXT_PUBLIC_.*(?:ANTHROPIC|GEMINI).*KEY/);
  assert.match(routeCodeIA, /brancheDeveloppementValide\(resultat\.siteId, branch\)/);
  assert.match(routeCodeIA, /cheminSensible\(path\)/);
  assert.match(routeCodeIA, /masquerSecrets\(content\)/);
  assert.match(routeCodeIA, /masquerSecrets\(instruction\)/);
  assert.match(routeCodeIA, /lireJsonLimite\(request\)/);
  assert.match(routeCodeIA, /reponseComplete\(provider, payload\)/);
  assert.doesNotMatch(routeCodeIA, /githubJson\(|create_branch|commit_files|merge_pull_request/);
});

test("les ecritures exigent une confirmation recente", () => {
  assert.equal(
    (routeCode.match(/exigerCodePersonnel\(request, authorization\.email\)/g) ?? []).length,
    2,
  );
});

test("les opérations de fichiers restent bornées aux branches de développement et vérifient la version Git", () => {
  assert.match(routeCode, /"rename_file",\s*"delete_file"/);
  assert.match(routeCode, /brancheDeveloppementValide\(params\.data\.siteId, branch\)/);
  assert.match(routeCode, /branch === repo\.default_branch/);
  assert.match(routeCode, /cheminSensible\(sourcePath\)/);
  assert.match(routeCode, /cheminSensible\(targetPath\)/);
  assert.match(routeCode, /source\.sha !== sourceSha/);
  assert.match(routeCode, /sourceEntry\.sha !== source\.sha/);
  assert.match(routeCode, /force: false/);
  assert.match(editeur, /Déplacer \$\{fichierOuvert\.path\} vers \$\{cible\}/);
  assert.match(editeur, /Supprimer définitivement \$\{fichierOuvert\.path\}/);
  assert.match(editeur, /Renommer \/ déplacer/);
  assert.match(editeur, />\s*Supprimer\s*</);
});

test("la branche principale reste consultable, mais jamais modifiable", () => {
  assert.match(
    routeCode,
    /if \(branch !== repository\.default_branch && !brancheDeveloppementValide\(params\.data\.siteId, branch\)\)/,
  );
  assert.match(routeCode, /read_only: !parsed\.data\.branch \|\| branch === repository\.default_branch/);
});

test("une branche refusee ramene l’editeur vers la branche principale", () => {
  assert.match(routeCode, /code: "BRANCHE_NON_CONSULTABLE"[\s\S]{0,100}default_branch: repository\.default_branch/);
  assert.match(editeur, /payload\.code === "BRANCHE_NON_CONSULTABLE"/);
  assert.match(editeur, /setBranche\(brancheParDefaut\)/);
  assert.match(editeur, /function brancheDeveloppementValide\(siteId: string, branch: string\)/);
  assert.match(editeur, /filter\(\(nom\) => brancheDeveloppementValide\(site\.id, nom\)\)/);
  assert.match(ficheSite, /<EditeurCode\s+key=\{site\.id\}/);
});

test("une reponse de branche annulee ne peut pas remplacer le choix courant", () => {
  assert.match(
    editeur,
    /const payload = await lireJson<ContenuDepot \| ReponseErreur>\(response\);\s*if \(controleur\.signal\.aborted\) return;\s*if \(\s*!response\.ok[\s\S]{0,160}"BRANCHE_NON_CONSULTABLE"/,
  );
});

test("la recherche rapide reste limitee aux fichiers visibles de la branche autorisee", () => {
  assert.match(routeCode, /mode: z\.enum\(\["directory", "files"\]\)/);
  assert.match(routeCode, /brancheDeveloppementValide\(params\.data\.siteId, branch\)[\s\S]{0,500}parsed\.data\.mode === "files"/);
  assert.match(routeCode, /\/git\/trees\/\$\{encodeURIComponent\(branch\)\}/);
  assert.match(routeCode, /cheminSensible\(entree\.path\)/);
  assert.match(editeur, /touche === "p" && !event\.shiftKey[\s\S]{0,120}ouvrirPalette\(\)/);
  assert.match(editeur, /nom du fichier/i);
  assert.match(editeur, /ArrowDown/);
  assert.match(editeur, /scoreChemin/);
});

test("Ctrl+Maj+P ouvre une palette filtrable de commandes de l’editeur", () => {
  assert.match(editeur, /touche === "p" && event\.shiftKey[\s\S]{0,100}ouvrirPalette\("commandes"\)/);
  assert.match(editeur, /Commandes <kbd>Ctrl\+Maj\+P<\/kbd>/);
  assert.match(editeur, /const commandesEditeur = \[/);
  assert.match(editeur, /"Enregistrer le fichier"/);
  assert.match(editeur, /"Rechercher \/ remplacer"/);
  assert.match(editeur, /"Créer une pull request"/);
  assert.match(editeur, /ouvrirResultatPalette\(resultatActif\)/);
  assert.match(editeur, /aria-label=\{typePalette === "commandes" \? "Palette de commandes"/);
});

test("les chargements de l’editeur ont un indicateur accessible et respectent la reduction des animations", () => {
  assert.match(editeur, /<ChargementConsole variante="mini" titre="Chargement" \/>/);
  assert.match(editeur, /<ChargementConsole\s+variante="ligne"/);
  assert.match(chargementConsole, /role="status"\s+aria-live="polite"/);
  assert.match(chargementConsole, /className="ui-spinner ui-spinner--console" aria-hidden="true"/);
  assert.match(stylesGlobaux, /\.ui-spinner\s*\{[^}]*animation:\s*ui-spinner-rotation/s);
  assert.match(stylesGlobaux, /@keyframes ui-spinner-rotation\s*\{/);
  assert.match(stylesGlobaux, /@media \(prefers-reduced-motion: reduce\)[\s\S]*?\.ui-spinner,[\s\S]*?animation:\s*none/s);
});

test("l'editeur permet de rechercher et remplacer dans un fichier", () => {
  assert.match(editeur, /import \{ openSearchPanel, search \} from "@codemirror\/search"/);
  assert.match(editeur, /Rechercher \/ remplacer/);
  assert.match(editeur, /extensions=\{extensions\}/);
  assert.match(editeur, /openSearchPanel\(vueEditeurRef\.current\)/);
});

test("l'explorateur de fichiers peut etre redimensionne a la souris ou au clavier", () => {
  assert.match(editeur, /role="separator"/);
  assert.match(editeur, /aria-valuemin=\{190\}/);
  assert.match(editeur, /aria-valuemax=\{480\}/);
  assert.match(editeur, /setPointerCapture\(event\.pointerId\)/);
  assert.match(editeur, /event\.key === "ArrowLeft" \|\| event\.key === "ArrowRight"/);
  assert.match(editeur, /--largeur-explorateur/);
  assert.match(editeurStyles, /cursor: col-resize/);
  assert.match(editeurStyles, /\.separateurExplorateur\s*\{\s*display: none;/);
});

test("l'explorateur présente l'arborescence pliable et son contenu reste défilable", () => {
  assert.match(editeur, /function construireArbre\(paths: string\[\], racine: string\)/);
  assert.match(editeur, /aria-expanded=\{entree\.type === "dir" \? ouvert : undefined\}/);
  assert.match(editeur, /className=\{styles\.listeImbrique\}/);
  assert.match(editeurStyles, /\.explorateur\s*\{[^}]*overflow: auto;/s);
  assert.match(editeurStyles, /\.accueilEditeur\s*\{[^}]*overflow: auto;/s);
  assert.match(editeurStyles, /\.boite\s*\{[^}]*box-sizing: border-box;/s);
});

test("le flux explique la branche, la pull request et le statut du déploiement Vercel", () => {
  assert.match(editeur, /la branche principale est en lecture seule/);
  assert.match(editeur, /pull request pour proposer la mise en production/);
  assert.match(editeur, /pas de compilation locale ni de mise à jour à chaque frappe/);
  assert.match(editeur, /En attente du déploiement Vercel/);
  assert.match(editeur, /Compilation Vercel en cours/);
});

test("le retour automatique a la ligne se bascule par bouton et avec Alt+Z", () => {
  assert.match(editeur, /EditorView\.lineWrapping/);
  assert.match(editeur, /event\.altKey && !modificateur && touche === "z"/);
  assert.match(editeur, /aria-pressed=\{retourALaLigne\}/);
  assert.match(editeur, /Retour à la ligne <kbd>Alt\+Z<\/kbd>/);
  assert.match(editeur, /Alt<\/kbd>\+<kbd>Z<\/kbd> : activer ou désactiver le retour à la ligne/);
});

test("la taille du texte se règle par boutons et raccourcis sans modifier le fichier", () => {
  assert.match(editeur, /function ajusterTaillePolice\(direction: -1 \| 0 \| 1\)/);
  assert.match(editeur, /Math\.max\(11, Math\.min\(22/);
  assert.match(editeur, /touche === "\+" \|\| touche === "="/);
  assert.match(editeur, /aria-label="Taille du texte"/);
  assert.match(editeur, /--taille-police-editeur/);
  assert.match(editeurStyles, /font-size: var\(--taille-police-editeur, 13px\)/);
});

test("la navigation Tab reste dans la fenêtre de l'editeur et rend le focus a son ouverture", () => {
  assert.match(editeur, /document\.activeElement instanceof HTMLElement \? document\.activeElement/);
  assert.match(editeur, /if \(event\.key === "Tab"\)/);
  assert.match(editeur, /event\.shiftKey && \([\s\S]{0,180}dernier\.focus\(\)/);
  assert.match(editeur, /!event\.shiftKey && \([\s\S]{0,180}premier\.focus\(\)/);
  assert.match(editeur, /focusAvantOuvertureRef\.current\.focus\(\)/);
});

test("l'historique Annuler/Rétablir reste propre à chaque fichier ouvert", () => {
  assert.match(editeur, /import \{ redo, undo \} from "@codemirror\/commands"/);
  assert.match(editeur, /key=\{fichierOuvert\.path\}/);
  assert.match(editeur, /undo\(vueEditeurRef\.current\)/);
  assert.match(editeur, /redo\(vueEditeurRef\.current\)/);
  assert.match(editeur, /Ctrl<\/kbd>\+<kbd>Z<\/kbd> : annuler/);
});

test("annuler les modifications restaure le brouillon depuis sa version d'origine après confirmation", () => {
  assert.match(editeur, /function annulerModificationsFichier\(\)/);
  assert.match(editeur, /Annuler toutes les modifications de \$\{nomCourt\(fichierOuvert\.path\)\}/);
  assert.match(editeur, /content: onglet\.originalContent/);
  assert.match(editeur, /Annuler les modifications/);
  assert.match(editeur, /disabled=\{!fichierModifie \|\| enregistrement \|\| enregistrementTout\}/);
});

test("l’assistant peut annuler le dernier lot sans écraser d’autres brouillons", () => {
  assert.match(editeur, /type AnnulationIA = \{/);
  assert.match(editeur, /annulationIA\.branch === branche/);
  assert.match(editeur, /ongletsRef\.current !== ongletsAvant \|\| brancheRef\.current !== brancheAvant/);
  assert.match(editeur, /function annulerDernierLotIA\(\)/);
  assert.match(editeur, /for \(const entree of annulationIA\.avant\)/);
  assert.match(editeur, /Annuler le dernier lot IA/);
  assert.match(editeur, /disabled=\{!annulationIAValide\}/);
  assert.match(editeur, /Lot IA annulé dans le brouillon\. Rien n’a été enregistré sur GitHub/);
});

test("la barre d'etat affiche la position et le langage du fichier", () => {
  assert.match(editeur, /onUpdate=\{\(update\)/);
  assert.match(editeur, /update\.state\.doc\.lineAt\(curseur\)/);
  assert.match(editeur, /Ln \{positionCurseur\.ligne\}, Col \{positionCurseur\.colonne\}/);
  assert.match(editeur, /UTF-8/);
  assert.match(editeur, /NOM_LANGAGE/);
});

test("Ctrl+G permet d'aller a une ligne et a une colonne sans depasser le fichier", () => {
  assert.match(editeur, /touche === "g" && !event\.shiftKey && fichierOuvert/);
  assert.match(editeur, /Aller à la ligne \(ligne ou ligne:colonne\)/);
  assert.match(editeur, /\^\(\\d\+\)\(\?::\(\\d\+\)\)\?\$/);
  assert.match(editeur, /numeroLigne > vue\.state\.doc\.lines/);
  assert.match(editeur, /EditorView\.scrollIntoView\(position, \{ y: "center" \}\)/);
  assert.match(editeur, /Aller à Ln <kbd>Ctrl\+G<\/kbd>/);
});

test("Ctrl+Tab parcourt les onglets ouverts dans les deux sens", () => {
  assert.match(editeur, /touche === "tab" && onglets\.length > 1/);
  assert.match(editeur, /const direction = event\.shiftKey \? -1 : 1/);
  assert.match(editeur, /setOngletActif\(onglets\[indexSuivant\]\.path\)/);
  assert.match(editeur, /Ctrl<\/kbd>\+<kbd>Tab<\/kbd> : fichier suivant/);
});

test("les onglets de même nom affichent leur chemin pour les distinguer", () => {
  assert.match(editeur, /function nomOnglet\(path: string, chemins: string\[\]\)/);
  assert.match(editeur, /autre !== path && nomCourt\(autre\) === nom/);
  assert.match(editeur, /nomOnglet\(onglet\.path, cheminsOnglets\)/);
  assert.match(editeur, /title=\{onglet\.path\}/);
});

test("les modifications sont visibles dans l'explorateur et fermer tous confirme avant perte", () => {
  assert.match(editeur, /data-ouvert=\{onglet \? "true" : undefined\}/);
  assert.match(editeur, /estModifie && <span className=\{styles\.indicateurModifie\}/);
  assert.match(editeur, /Fermer tous/);
  assert.match(editeur, /fermerTousOnglets/);
  assert.match(editeur, /ongletsModifies\.length > 0 &&[\s\S]{0,160}window\.confirm/);
});

test("la creation de fichier utilise une boite integree et refuse les noms deja presents", () => {
  assert.match(editeur, /role="dialog"[\s\S]{0,120}aria-labelledby="titre-nouveau-fichier"/);
  assert.match(editeur, /Nom ou chemin du fichier/);
  assert.match(editeur, /fichiersDepot\.includes\(cible\)/);
  assert.match(editeur, /segments\.some\(\(segment\) => !segment \|\| segment === "\." \|\| segment === "\.\."/);
  assert.match(editeur, /setDialogueNouveauFichier\(false\)/);
});

test("la duplication crée un brouillon non sensible sous un nom disponible", () => {
  assert.match(editeur, /function ouvrirDialogueDupliquerFichier\(\)/);
  assert.match(editeur, /fichierOuvert\.secretsMasked > 0/);
  assert.match(editeur, /suffixe = numero === 1 \? "-copie"/);
  assert.match(editeur, /content: fichierSourceDuplique\?\.content \?\? ""/);
  assert.match(editeur, /Dupliquer\s*<\/button>/);
  assert.match(editeur, /fichierSourceDuplique \? "Dupliquer un fichier"/);
  assert.match(editeur, /fichierSourceDuplique \? "Créer la copie"/);
});

test("les raccourcis ne ferment pas d'onglet pendant la saisie dans les champs", () => {
  assert.match(editeur, /if \(paletteOuverte \|\| dialogueNouveauFichier\) return/);
  assert.match(editeur, /cible\?\.closest\("input, textarea, select, \[contenteditable='true'\]"\)/);
  assert.match(editeur, /champSaisie && !dansEditeur && touche !== "s" && touche !== "p"/);
});

test("un depot sans projet Vercel ne bloque pas les ecritures", () => {
  assert.match(
    routeCode,
    /if \(!depot\.vercelProjectId\) \{[\s\S]{0,300}return null;/,
  );
});

test("les ecritures exigent development.edit et github.manage", () => {
  assert.match(routeCode, /export async function POST/);
  assert.match(routeCode, /export async function PUT/);
  assert.equal(
    (routeCode.match(/requirePlatformPermission\(request, "development\.edit"\)/g) ?? []).length,
    2,
  );
  assert.match(routeCode, /roleAutorisePermission\(authorization\.role, "github\.manage"\)/);
});

test("aucune ecriture ne peut viser la branche principale", () => {
  assert.match(
    routeCode,
    /repository\.default_branch === parsed\.data\.branch[\s\S]{0,200}status: 403/,
  );
  assert.match(
    routeCode,
    /branch === repo\.default_branch[\s\S]{0,200}status: 400/,
  );
  assert.match(routeCode, /brancheDeveloppementValide\(params\.data\.siteId, parsed\.data\.branch\)/);
  assert.match(routeCode, /mgs\/development\/\$\{siteId\}\//);
});

test("les fichiers sensibles et les secrets sont refuses ou masques", () => {
  assert.match(routeCode, /cheminSensible\(parsed\.data\.path\)/);
  assert.match(routeCode, /cheminSensible\(item\.path\)/);
  assert.match(routeCode, /masquerSecrets\(source\)/);
  assert.match(routeCode, /masquerSecrets\(parsed\.data\.content\)/);
  assert.match(routeCode, /status: 422/);
});

test("les previews Vercel sont auditees avant toute ecriture Git", () => {
  assert.match(routeCode, /verifierVariablesPreview\(resultat\.envs\)/);
  assert.match(routeCode, /verifierIsolationPreview\(depot\)/);
  assert.equal((routeCode.match(/await verifierIsolationPreview\(depot\)/g) ?? []).length, 2);
  assert.match(routeCode, /Preview\/Development/);
});

test("un commit ne s'applique que si le SHA lu correspond encore", () => {
  assert.match(routeCode, /if \(currentSha !== parsed\.data\.sha\)/);
  assert.match(routeCode, /fichiersActuels\.some\(\(sha, index\) => sha !== files\[index\]\.sha\)/);
  assert.match(routeCode, /status: 409/);
});

test("les actions de developpement sont journalisees", () => {
  for (const action of [
    "branche_developpement_creee",
    "fichier_developpement_modifie",
    "fichiers_developpement_commites",
    "pull_request_developpement_creee",
    "pull_request_fusionnee_production",
  ]) {
    assert.match(routeCode, new RegExp(action));
  }
  assert.match(routeCode, /journaliserAction\(getAdminClient\(\), authorization\.email/);
});

test("la fiche site ouvre un editeur de code dans une section dediee", () => {
  assert.match(ficheSite, /id: "development", label: "Développement"/);
  assert.match(ficheSite, /Ouvrir l’éditeur de code/);
  assert.match(ficheSite, /<EditeurCode/);
  assert.match(ficheSite, /canEdit=\{permissions\?\.development_edit === true\}/);
  assert.match(ficheSite, /canMerge=\{permissions\?\.production_deploy === true\}/);
  assert.match(routeOverview, /development_edit: roleAutorisePermission\(authorization\.role, "development\.edit"\)/);
  assert.match(routeOverview, /production_deploy: roleAutorisePermission\(authorization\.role, "production\.deploy"\)/);
});

test("l'editeur reste sur les routes MGS et ne touche jamais la production", () => {
  assert.match(editeur, /\/api\/admin\/sites\/integrations\?site_id=/);
  assert.match(editeur, /\/code`, \{/);
  assert.match(editeur, /action: "create_branch"/);
  assert.match(editeur, /action: "create_pull_request"/);
  assert.match(editeur, /action: "merge_pull_request"/);
  assert.match(editeur, /pull\.head_branch === branche/);
  assert.match(editeur, /reviewed_head_sha: pullRequestBranche\.head_sha/);
  assert.match(editeur, /Commit examiné/);
  assert.match(editeur, /GitHub doit confirmer que les contrôles requis sont réussis/);
  assert.match(editeur, /La branche principale est protégée/);
  assert.doesNotMatch(editeur, /force:\s*true/);
});

test("la fusion exige le role production, une reauthentification et une PR propre", () => {
  assert.match(routeCode, /"merge_pull_request"/);
  assert.match(routeCode, /roleAutorisePermission\(authorization\.role, "production\.deploy"\)/);
  assert.match(routeCode, /exigerReauthentification\(request, authorization\.email\)/);
  assert.match(routeCode, /brancheDeveloppementValide\(params\.data\.siteId, branch\)/);
  assert.match(routeCode, /pull\.draft === true/);
  assert.match(routeCode, /pull\.mergeable !== true \|\| pull\.mergeable_state !== "clean"/);
  assert.match(routeCode, /pull\.head\.sha !== parsed\.data\.reviewed_head_sha/);
  assert.match(routeCode, /method: "PUT"/);
  assert.match(routeCode, /merge_method: "squash", sha: parsed\.data\.reviewed_head_sha/);
  assert.match(routeIntegrations, /head_sha: typeof pull\.head\?\.sha === "string"/);
  assert.match(routeCode, /fusion\.merged !== true/);
});

test("l’éditeur ne redemande le code personnel qu’une fois par ouverture", () => {
  assert.match(editeur, /preparerAccesEcriture/);
  assert.match(editeur, /demanderPhraseSecurite\(\)/);
  assert.match(editeur, /phraseSecuriteRef\.current = phrase/);
  assert.match(editeur, /headers\.set\("x-admin-security-phrase", encoderPhraseSecurite\(phrase\)\)/);
  assert.match(editeur, /phraseSecuriteRef\.current = null/);
  assert.match(editeur, /Il ne sera pas redemandé pour chaque action/);
  assert.match(routeCode, /await exigerCodePersonnel\(request, authorization\.email\)/);
});

test("la demande de code reste visible et utilisable au-dessus de l'editeur", () => {
  assert.match(reauthStyles, /\.overlay\s*\{[^}]*z-index:\s*140/s);
  assert.match(
    editeur,
    /!boiteActuelle\?\.contains\(elementActif\)[\s\S]{0,120}elementActif\.closest\('\[role="dialog"\]\[aria-modal="true"\]'\)/,
  );
});

test("la zone de code a une hauteur contrainte pour activer le defilement interne", () => {
  assert.match(editeur, /className=\{styles\.codeMirror\}/);
  assert.match(editeurStyles, /\.zoneEditeur\s*\{[^}]*min-height:\s*0/s);
  assert.match(editeurStyles, /\.codeMirror\s*\{[^}]*height:\s*100%[^}]*min-height:\s*0[^}]*overflow:\s*hidden/s);
  assert.match(editeurStyles, /\.zoneEditeur :global\(\.cm-scroller\)\s*\{[^}]*overflow:\s*auto/s);
  assert.match(editeurStyles, /\.voile\s*\{[^}]*background:\s*var\(--voile\)/s);
  assert.match(editeurStyles, /\.zoneEditeur :global\(\.cm-editor\)\s*\{[^}]*background:\s*var\(--surface\)[^}]*color:\s*var\(--ink\)/s);
  assert.match(editeurStyles, /\.zoneEditeur :global\(\.cm-scroller\),\s*\.zoneEditeur :global\(\.cm-content\)\s*\{\s*background:\s*var\(--surface\)/s);
  assert.doesNotMatch(editeurStyles, /#[\da-f]{3,8}\b|rgba?\(/i);
});

test("les commandes de l'editeur ont des cibles tactiles de 44px sur mobile", () => {
  const debutMobile = editeurStyles.indexOf("@media (max-width: 900px)");
  assert.notEqual(debutMobile, -1);
  const stylesMobiles = editeurStyles.slice(debutMobile);
  assert.match(stylesMobiles, /\.boite :is\(button, input, select\)\s*\{\s*min-height: var\(--cible-tactile\);/);
  assert.match(stylesMobiles, /\.boite button\s*\{\s*min-width: var\(--cible-tactile\);/);
});

test("l'editeur ouvre le dossier deploye et sait creer un fichier", () => {
  assert.match(editeur, /const RACINE_DEPLOYEE = "templates\/next-generic"/);
  assert.match(editeur, /useState\(RACINE_DEPLOYEE\)/);
  assert.match(editeur, /repliRacine/);
  assert.match(editeur, /\+ Nouveau fichier/);
  assert.match(editeur, /sha: fichierOuvert\.sha/);
  assert.match(editeur, /fichierOuvert\.content !== fichierOuvert\.originalContent/);
});

test("un chargement de fichier annule ne peut pas contaminer la branche suivante", () => {
  const changementBranche = editeur.slice(
    editeur.indexOf("function changerDeBranche("),
    editeur.indexOf("\n  /**", editeur.indexOf("function changerDeBranche(")),
  );
  const creationBranche = editeur.slice(
    editeur.indexOf("async function creerBranche()"),
    editeur.indexOf("async function enregistrer()", editeur.indexOf("async function creerBranche()")),
  );
  assert.match(editeur, /const ouverturesFichierRef = useRef\(new Map<string, AbortController>\(\)\)/);
  assert.match(editeur, /generationBrancheRef\.current \+= 1/);
  assert.match(editeur, /signal: controleur\.signal/);
  assert.match(editeur, /generationOuverture !== generationBrancheRef\.current/);
  assert.match(changementBranche, /annulerOuverturesFichier\(\)/);
  assert.match(creationBranche, /annulerOuverturesFichier\(\)/);
});

test("l’editeur conserve plusieurs brouillons et les enregistre en commit atomique", () => {
  assert.match(editeur, /role="group" aria-label="Fichiers ouverts"/);
  assert.match(editeur, /aria-pressed={onglet\.path === ongletActif}/);
  assert.match(editeur, /Ctrl<\/kbd>\+<kbd>Maj<\/kbd>\+<kbd>S/);
  assert.match(editeur, /action: "commit_files"/);
  assert.match(editeur, /FICHIERS_ENREGISTREMENT_MAX = 10/);
  assert.match(editeur, /setOnglets\(\(actuels\) => actuels\.map/);
  assert.match(routeCode, /sha: z\.string\(\)\.regex[\s\S]{0,80}\.nullable\(\)/);
});

test("un fichier contenant une valeur masquée ne peut pas être réécrit", () => {
  assert.match(editeur, /fichierOuvert\.secretsMasked > 0/);
  assert.match(editeur, /editable=\{peutModifier && fichierOuvert\.secretsMasked === 0\}/);
});

test("un dossier absent renvoie 404 et l'editeur revient a la racine", () => {
  assert.match(routeCode, /class ErreurGitHub extends Error/);
  assert.match(routeCode, /error instanceof ErreurGitHub && error\.statut === 404/);
  assert.match(editeur, /setRepliRacine\(true\)/);
  assert.match(editeur, /setRepliRacine\(false\)/);
});

test("la vue integrations annonce l'edition seulement aux roles autorises", () => {
  assert.match(routeIntegrations, /const editionSource = roleAutorisePermission\(authorization\.role, "development\.edit"\)/);
  assert.match(routeIntegrations, /source_editing: editionSource/);
  assert.match(routeIntegrations, /production_deploy: deploiementProduction/);
  assert.match(routeIntegrations, /head_branch: typeof pull\.head\?\.ref === "string"/);
  assert.match(routeIntegrations, /base_branch: typeof pull\.base\?\.ref === "string"/);
});
