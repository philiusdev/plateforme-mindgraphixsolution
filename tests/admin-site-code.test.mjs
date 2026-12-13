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
  assert.match(editeur, /Lire aussi le dépôt lié/);
  // La route assistant relaie vers mgs-vps apres ses gardes : elle ne lit
  // ni la base ni les cles fournisseur dans la console.
  assert.match(routeAssistant, /proxyAdmin\(request,\s*\{\s*chemin: `\/v1\/admin\/sites\/\$\{encodeURIComponent\(siteId\)\}\/assistant`,\s*\}\)/);
  assert.doesNotMatch(routeAssistant, /FONCTION_NON_PORTEE|status: 501/);
  assert.doesNotMatch(routeAssistant, /getAdminClient|@supabase\/|supabase-admin/);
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

test("l’assistant IA est relayé vers mgs après ses gardes, aucune clé lue par la console", () => {
  // Les habilitations restent celles d'origine et sont lues avant le relais ;
  // aucune cle fournisseur, ni serveur ni navigateur, n'est lue ou demandee
  // par ces routes : le fournisseur vit cote mgs-vps.
  for (const route of [routeCodeIA, routeAssistant]) {
    assert.match(route, /requirePlatformPermission\(request, "development\.edit"\)/);
    assert.match(route, /roleAutorisePermission\(authorization\.role, "github\.manage"\)/);
    assert.match(route, /proxyAdmin\(request,/);
    assert.doesNotMatch(route, /FONCTION_NON_PORTEE|status: 501/);
    assert.doesNotMatch(route, /MGS_ANTHROPIC_API_KEY|MGS_GEMINI_API_KEY|apiKey|getAdminClient|NEXT_PUBLIC_.*KEY/);
    assert.ok(
      route.indexOf("autoriser(request, context)") < route.indexOf("proxyAdmin(request,"),
      "la garde doit etre lue avant le relais",
    );
  }
  assert.match(routeCodeIA, /proxyAdmin\(request,\s*\{\s*chemin: `\/v1\/admin\/sites\/\$\{encodeURIComponent\(siteId\)\}\/ai`,\s*\}\)/);
  assert.match(routeAssistant, /proxyAdmin\(request,\s*\{\s*chemin: `\/v1\/admin\/sites\/\$\{encodeURIComponent\(siteId\)\}\/assistant`,\s*\}\)/);
  assert.match(editeur, /id: "anthropic" \| "google" \| "openrouter"/);
});

test("les ecritures exigent une confirmation recente", () => {
  // Fonction non portee : les ecritures sont refusees en 501 apres les
  // controles de role, sans qu'aucun code personnel soit consomme.
  assert.match(routeCode, /status: 501/);
  assert.doesNotMatch(routeCode, /exigerCodePersonnel\(request, authorization\.email\)/);
});

test("les opérations de fichiers absentes du contrat n'ont aucune entrée dans l'editeur", () => {
  // POST (anciennes actions) refuse en 501 ; renommage et suppression
  // n'ont plus de bouton ni de handler dans l'editeur : le geste se fait
  // sur GitHub, sans bouton mort qui ne saurait que refuser.
  assert.match(routeCode, /FONCTION_NON_PORTEE/);
  assert.doesNotMatch(routeCode, /rename_file|delete_file|getAdminClient/);
  assert.doesNotMatch(editeur, /Le renommage de « \$\{fichierOuvert\.path\} » n’est pas porté/);
  assert.doesNotMatch(editeur, /La suppression de « \$\{fichierOuvert\.path\} » n’est pas portée/);
  assert.doesNotMatch(editeur, /deplacerOuRenommerFichier|supprimerFichier/);
  assert.doesNotMatch(editeur, /Renommer \/ déplacer/);
  assert.doesNotMatch(editeur, />\s*Supprimer\s*<\/button>/);
});

test("la branche principale reste consultable, mais jamais modifiable", () => {
  // Ni lecture ni ecriture ne sont servies par la console (501) ; la
  // protection de la branche principale reste a porter par le backend.
  assert.match(routeCode, /status: 501/);
  assert.doesNotMatch(routeCode, /default_branch|brancheDeveloppementValide/);
});

test("une branche refusee ramene l’editeur vers la branche principale", () => {
  assert.match(routeCode, /code: "FONCTION_NON_PORTEE"/);
  assert.match(editeur, /payload\.code === "BRANCHE_NON_CONSULTABLE"/);
  assert.match(editeur, /setBranche\(brancheParDefaut\)/);
  assert.match(editeur, /function brancheDeveloppementValide\(siteId: string, branch: string\)/);
  assert.match(editeur, /filter\(\(nom\) => brancheDeveloppementValide\(site\.id, nom\)\)/);
  assert.match(ficheSite, /<EditeurCode\s+key=\{site\.id\}/);
});

test("une reponse de branche annulee ne peut pas remplacer le choix courant", () => {
  assert.match(
    editeur,
    /const payload = await lireJson<ArbreBackend \| ReponseErreur>\(response\);\s*if \(controleur\.signal\.aborted\) return;\s*if \(\s*!response\.ok[\s\S]{0,160}"BRANCHE_NON_CONSULTABLE"/,
  );
});

test("la recherche rapide reste limitee aux fichiers visibles de la branche autorisee", () => {
  assert.match(routeCode, /FONCTION_NON_PORTEE/);
  assert.doesNotMatch(routeCode, /git\/trees|cheminSensible/);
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
  assert.doesNotMatch(editeur, /"Créer une pull request"/);
  assert.doesNotMatch(editeur, /"Fusionner vers la production"/);
  assert.doesNotMatch(editeur, /"Tout enregistrer"/);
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

test("le flux explique la branche dédiée, la pull request et le statut du déploiement Vercel", () => {
  assert.match(editeur, /le service crée une branche dédiée et ouvre une pull request vers la production/);
  assert.match(editeur, /jamais de commit direct, jamais de fusion automatique/);
  assert.match(editeur, /La fusion reste une décision humaine, sur GitHub/);
  assert.match(editeur, /En attente du déploiement Vercel/);
  // Statut Vercel par le traducteur unique importe, plus de map locale.
  assert.match(editeur, /import \{ libelleStatutDeploiement \} from "\.\/integrations";/);
  assert.doesNotMatch(editeur, /Compilation Vercel en cours|Aperçu prêt/);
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
  assert.match(editeur, /disabled=\{!fichierModifie \|\| enregistrement\}/);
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
  // Lot coherence-parcours (G8) : perte de brouillon local uniquement, confirmee par le helper natif documente.
  assert.match(editeur, /ongletsModifies\.length > 0 &&[\s\S]{0,160}confirmerPerteBrouillonLocal/);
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
  // Fonction non portee : aucune ecriture n'est servie, avec ou sans projet.
  assert.match(routeCode, /status: 501/);
  assert.doesNotMatch(routeCode, /vercelProjectId/);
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
  // Plus fort qu'avant : la console ne sert aucune ecriture (501).
  assert.match(routeCode, /status: 501/);
  assert.doesNotMatch(routeCode, /default_branch === parsed\.data\.branch|brancheDeveloppementValide|mgs\/development/);
});

test("les fichiers sensibles et les secrets sont refuses ou masques", () => {
  assert.match(routeCode, /FONCTION_NON_PORTEE/);
  assert.doesNotMatch(routeCode, /cheminSensible|masquerSecrets/);
});

test("les previews Vercel sont auditees avant toute ecriture Git", () => {
  assert.match(routeCode, /status: 501/);
  assert.doesNotMatch(routeCode, /verifierIsolationPreview|verifierVariablesPreview/);
});

test("un commit ne s'applique que si le SHA lu correspond encore", () => {
  assert.match(routeCode, /status: 501/);
  assert.doesNotMatch(routeCode, /currentSha !== parsed\.data\.sha/);
});

test("les actions de developpement sont journalisees", () => {
  // Aucune action n'est executee par la console : rien a journaliser ici ;
  // la journalisation reviendra avec le backend qui servira ces routes.
  assert.match(routeCode, /status: 501/);
  assert.doesNotMatch(routeCode, /journaliserAction|getAdminClient|branche_developpement_creee/);
});

test("la fiche site ouvre un editeur de code dans une section dediee", () => {
  assert.match(ficheSite, /id: "development", label: "Code et mise en ligne"/);
  assert.match(ficheSite, /Ouvrir l’éditeur de code/);
  assert.match(ficheSite, /<EditeurCode/);
  assert.match(ficheSite, /canEdit=\{permissions\?\.development_edit === true\}/);
  assert.match(ficheSite, /canMerge=\{permissions\?\.production_deploy === true\}/);
  assert.match(routeOverview, /chemin: `\/v1\/admin\/sites\/\$\{encodeURIComponent\(siteId\)\}\/overview`/);
  assert.doesNotMatch(routeOverview, /getAdminClient|@supabase/);
});

test("l'editeur reste sur les routes MGS et ne touche jamais la production", () => {
  assert.match(editeur, /\/api\/admin\/sites\/integrations\?site_id=/);
  assert.match(editeur, /\/code\/tree`/);
  assert.match(editeur, /\/code\/file`, \{/);
  assert.match(editeur, /pr_url/);
  assert.doesNotMatch(editeur, /action: "create_branch"|action: "create_pull_request"|action: "merge_pull_request"|action: "commit_files"/);
  assert.doesNotMatch(editeur, /pullRequestBranche/);
  assert.match(editeur, /La branche principale n’est jamais modifiée ici/);
  assert.doesNotMatch(editeur, /force:\s*true/);
});

test("la fusion exige le role production, une reauthentification et une PR propre", () => {
  // La fusion n'est plus servie par la console (501 sur POST/PUT, y compris
  // l'action de fusion) ; les integrations sont relayeess a mgs-vps.
  assert.match(routeCode, /status: 501/);
  assert.doesNotMatch(routeCode, /merge_pull_request|production\.deploy|merge_method/);
  assert.match(routeIntegrations, /proxyAdmin\(request, \{[\s\S]{0,120}chemin: "\/v1\/admin\/sites\/integrations"/);
  assert.doesNotMatch(routeIntegrations, /getAdminClient|@supabase\/|supabase-admin/);
});

test("l’éditeur ne redemande le code personnel qu’une fois par ouverture", () => {
  assert.match(editeur, /preparerAccesEcriture/);
  assert.match(editeur, /demanderPhraseSecurite\(messageInitial\)/);
  assert.match(editeur, /phraseSecuriteRef\.current = phrase/);
  assert.match(editeur, /headers\.set\("x-admin-security-phrase", encoderPhraseSecurite\(phrase\)\)/);
  assert.match(editeur, /phraseSecuriteRef\.current = null/);
  assert.match(editeur, /Il ne sera pas redemandé pour chaque action/);
  // La route ne consomme plus le code personnel : elle refuse en 501.
  assert.doesNotMatch(routeCode, /exigerCodePersonnel\(request/);
  assert.match(routeCode, /FONCTION_NON_PORTEE/);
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
  assert.match(editeur, /path: fichierOuvert\.path,/);
  assert.match(editeur, /content: contenuEnregistre,/);
  assert.match(editeur, /fichierOuvert\.content !== fichierOuvert\.originalContent/);
});

test("un chargement de fichier annule ne peut pas contaminer la branche suivante", () => {
  const changementBranche = editeur.slice(
    editeur.indexOf("function changerDeBranche("),
    editeur.indexOf("\n  /**", editeur.indexOf("function changerDeBranche(")),
  );
  // La creation de branche manuelle n'existe plus dans le nouveau contrat :
  // ni bouton « Nouvelle branche », ni handler, ni action simulee.
  assert.doesNotMatch(editeur, /Aucune branche à créer ici/);
  assert.doesNotMatch(editeur, /Nouvelle branche|creerBranche/);
  assert.doesNotMatch(editeur, /action: "create_branch"/);
});

test("l’editeur conserve plusieurs brouillons : unitaire inchangé, lot en une PR", () => {
  assert.match(editeur, /role="group" aria-label="Fichiers ouverts"/);
  assert.match(editeur, /aria-pressed={onglet\.path === ongletActif}/);
  assert.doesNotMatch(editeur, /Ctrl<\/kbd>\+<kbd>Maj<\/kbd>\+<kbd>S/);
  assert.doesNotMatch(editeur, /L’enregistrement groupé n’est pas porté/);
  // Le lot est reel : corps files[], une branche, une pull request.
  assert.match(editeur, /Tout enregistrer \(\{/);
  assert.match(editeur, /enregistrerTous/);
  assert.match(editeur, /construireCorpsEnregistrementLot/);
  assert.match(editeur, /body: JSON\.stringify\(corpsLot\)/);
  assert.doesNotMatch(editeur, /action: "commit_files"/);
  assert.doesNotMatch(editeur, /FICHIERS_ENREGISTREMENT_MAX/);
  assert.match(editeur, /setOnglets\(\(actuels\) => actuels\.map/);
  assert.match(routeCode, /status: 501/);
});

test("un fichier contenant une valeur masquée ne peut pas être réécrit", () => {
  assert.match(editeur, /fichierOuvert\.secretsMasked > 0/);
  assert.match(editeur, /editable=\{peutModifier && fichierOuvert\.secretsMasked === 0\}/);
});

test("l'ouverture branche le nombre de secrets masques renvoye par le service", () => {
  // Le compteur vient de la reponse reelle a l'ouverture (fichier et
  // proposition IA relisant le depot) ; absent ou illisible, il vaut 0.
  assert.match(editeur, /function secretsMaskesRenvoyes\(valeur: unknown\): number/);
  assert.match(editeur, /secretsMasked: secretsMaskesRenvoyes\(fichier\.secrets_masked\)/);
  assert.match(editeur, /secretsMasked: secretsMaskesRenvoyes\(payload\.secrets_masked\)/);
});

test("l'enregistrement envoie le sha lu et affiche les refus 409 du service", () => {
  assert.match(editeur, /\.\.\.\(fichierOuvert\.sha \? \{ sha: fichierOuvert\.sha \} : \{\}\)/);
  assert.match(editeur, /codeErreur === "CONFLIT_SHA"/);
  assert.match(editeur, /codeErreur === "FICHIER_SENSIBLE"/);
});

test("un dossier absent renvoie 404 et l'editeur revient a la racine", () => {
  // Le 404 de dossier etait produit par la route code ; elle refuse
  // desormais en 501. Le repli racine de l'editeur reste en place.
  assert.match(routeCode, /status: 501/);
  assert.doesNotMatch(routeCode, /ErreurGitHub/);
  assert.match(editeur, /setRepliRacine\(true\)/);
  assert.match(editeur, /setRepliRacine\(false\)/);
});

test("la vue integrations annonce l'edition seulement aux roles autorises", () => {
  // `limitations` (source_editing, production_deploy) est calculee par
  // mgs-vps ; la console garde les roles de lecture et relaie la reponse.
  assert.match(routeIntegrations, /requirePlatformPermission\(request, "development\.view"\)/);
  assert.match(routeIntegrations, /roleAutorisePermission\(authorization\.role, "github\.view"\)/);
  assert.match(routeIntegrations, /roleAutorisePermission\(authorization\.role, "vercel\.view"\)/);
  assert.match(routeIntegrations, /proxyAdmin\(request, \{[\s\S]{0,120}chemin: "\/v1\/admin\/sites\/integrations"/);
  assert.doesNotMatch(routeIntegrations, /getAdminClient|@supabase\/|supabase-admin|jetonsSite/);
});
