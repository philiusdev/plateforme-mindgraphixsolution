import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";

// Contrat UI <-> backend de l'analyse automatique du wizard client
// (components/admin/provisionner-site.tsx). La PR #164 (feat/wizard-client-analyse)
// a posé le bouton « Analyser le dépôt » ; la branche feat/wizard-auto-analyse
// le remplace par un declenchement automatique a la selection du depot, avec un
// « Reessayer » discret sur echec. Ce test fige ce contrat en source-grep
// uniquement : lecture du fichier source + sous-chaines, comme
// tests/admin-notifications.test.mjs et tests/admin-development-provider-access.test.mjs.
//
// SANS routage et SANS rendu DOM : aucun import applicatif ici.
//
// Volontairement ABSENT de ce fichier :
// - la garde github.view de la route
//   app/api/admin/development/providers/github/analyser/route.ts — elle est
//   couverte par l'expert, ne pas la ré-asserter ici ;
// - tout badge « fr-EE » ou dépendance externe : ce flux n'en comporte pas,
//   seules des assertions de texte source sont posées plus bas.

const lire = (chemin) => readFileSync(new URL(chemin, import.meta.url), "utf8");

const wizard = lire("../components/admin/provisionner-site.tsx");

test("wizard : la section « Analyse du dépôt » apparaît APRÈS le bloc Client et AVANT le bloc Accès", () => {
  const client = wizard.indexOf("<h3>Client</h3>");
  const depot = wizard.indexOf("<h3>Dépôt GitHub à rattacher</h3>");
  const analyse = wizard.indexOf("Analyse du dépôt");
  const acces = wizard.indexOf("<h3>Accès</h3>");
  assert.notEqual(client, -1, "le bloc Client existe");
  assert.notEqual(depot, -1, "le bloc Dépôt GitHub existe");
  assert.notEqual(analyse, -1, "la section Analyse du dépôt existe");
  assert.notEqual(acces, -1, "le bloc Accès existe");
  // Ordre source imposé par la PR #164 : Client -> Dépôt -> Analyser -> Accès.
  assert.ok(client < depot, "le bloc Dépôt GitHub suit le bloc Client");
  assert.ok(depot < analyse, "l'analyse vient après la sélection du dépôt");
  assert.ok(analyse < acces, "la section Analyse du dépôt précède le bloc Accès");
});

test("wizard : la selection d'un depot declenche l'analyse automatiquement", () => {
  // L'appel passe par fetchAvecReauthentification (re-auth silencieuse sur 401),
  // avec le même contrat de paramètres que la route : ?repository=…&compte_id=…
  assert.match(
    wizard,
    /fetchAvecReauthentification\(\s*\n\s*`\/api\/admin\/development\/providers\/github\/analyser\?\$\{params\.toString\(\)\}`/,
  );
  assert.match(wizard, /new URLSearchParams\(\{ repository: depot \}\)/);
  assert.match(wizard, /params\.set\("compte_id", compteGitHubSelectionne\)/);
  // L'UI n'appelle jamais GitHub en direct : la route serveur est la seule porte.
  assert.doesNotMatch(wizard, /https:\/\/api\.github\.com\//);
  // Le choix d'un depot dans la liste lance l'analyse sans bouton intermediaire :
  // remise a zero puis appel explicite avec le nom du depot.
  assert.match(
    wizard,
    /setDepotGithubExistant\(depot\.full_name\);\s*\n\s*reinitialiserAnalyse\(\);\s*\n\s*void analyserDepot\(depot\.full_name\);/,
  );
  // Plus aucun bouton « Analyser le depot » : la route est appelee par la
  // selection. En cas d'echec, un « Reessayer » discret reste disponible.
  assert.doesNotMatch(wizard, /Analyser le dépôt/);
  assert.match(
    wizard,
    /onClick=\{\(\) => void analyserDepot\(\)\}>\s*\n\s*Réessayer\s*\n\s*<\/button>/,
  );
});

test("wizard : l'état de l'analyse disparaît dès que le dépôt change", () => {
  // La remise à zéro est un gestionnaire partagé (pas un effet, qui déclenche
  // le guard ESLint set-state-in-effect) : il invalide la requête en cours et
  // efface rapport, erreur, chargement et case administrateur.
  const remiseAZero = wizard.match(
    /const reinitialiserAnalyse = useCallback\(\(\) => \{[\s\S]*?\}, \[\]\)/,
  );
  assert.ok(remiseAZero, "le gestionnaire partagé reinitialiserAnalyse() existe");
  assert.match(remiseAZero[0], /analyseRequeteRef\.current \+= 1/);
  assert.match(remiseAZero[0], /setAnalyseEnCours\(false\)/);
  assert.match(remiseAZero[0], /setAnalyseDepot\(null\)/);
  assert.match(remiseAZero[0], /setAnalyseErreur\(null\)/);
  assert.match(remiseAZero[0], /setUtiliserAdminDetecte\(false\)/);

  // Le choix d'un dépôt dans la liste rappelle reinitialiserAnalyse().
  assert.match(
    wizard,
    /setDepotGithubExistant\(depot\.full_name\);\s*\n\s*reinitialiserAnalyse\(\);/,
  );
  // Le retrait du dépôt sélectionné rappelle reinitialiserAnalyse().
  assert.match(
    wizard,
    /setDepotGithubExistant\(""\);\s*\n\s*reinitialiserAnalyse\(\);/,
  );
  // Le changement de connecteur vide le dépôt : la section Analyse retombe
  // alors sur l'état vide « Aucun dépôt sélectionné ».
  assert.match(
    wizard,
    /setCompteGitHubSelectionne\(event\.target\.value\);\s*\n\s*setDepotGithubExistant\(""\);/,
  );
  assert.match(wizard, /\{!depotGithubExistant \? \(/);
  assert.match(wizard, /titre="Aucun dépôt sélectionné"/);

  // Les réponses d'analyse périmées (dépôt différent entretemps) sont écartées.
  assert.match(wizard, /const requete = \+\+analyseRequeteRef\.current/);
  assert.match(wizard, /if \(requete !== analyseRequeteRef\.current\) return/);

  // La réinitialisation complète du formulaire retrouve la même remise à zéro.
  const reinitialiser = wizard.slice(
    wizard.indexOf("function reinitialiser()"),
    wizard.indexOf("async function provisionner("),
  );
  assert.notEqual(reinitialiser.length, wizard.length, "le bloc reinitialiser() est borné");
  assert.match(reinitialiser, /analyseRequeteRef\.current \+= 1/);
  assert.match(reinitialiser, /setAnalyseDepot\(null\)/);
  assert.match(reinitialiser, /setAnalyseEnCours\(false\)/);
  assert.match(reinitialiser, /setAnalyseErreur\(null\)/);
  assert.match(reinitialiser, /setUtiliserAdminDetecte\(false\)/);
});

test("wizard : « Utiliser cet administrateur » n'est coché que si un email est détecté", () => {
  // L'encart administrateur — donc la case — n'est monté que sous la garde
  // « au moins un email détecté » ; sans détection, elle n'existe pas.
  const garde = wizard.indexOf("analyseDepot.administrateur.emails.length > 0 && (");
  const etiquette = wizard.indexOf("Utiliser cet administrateur comme compte initial");
  assert.notEqual(garde, -1, "la garde emails.length > 0 existe");
  assert.notEqual(etiquette, -1, "la case « Utiliser cet administrateur » existe");
  assert.ok(garde < etiquette, "la case n'est montée que sous la garde emails.length > 0");
  assert.match(
    wizard,
    /type="checkbox"\s*\n\s*checked=\{utiliserAdminDetecte\}/,
  );
  // Cocher la case pré-remplit le courriel responsable avec le premier email détecté.
  assert.match(wizard, /setAdminEmail\(analyseDepot\.administrateur\.emails\[0\]\)/);
  // La case ne peut passer à true que dans la branche « premier email présent » ;
  // sinon elle est explicitement ramenée à false après analyse.
  assert.match(
    wizard,
    /const premierEmail = rapport\.administrateur\.emails\[0\];\s*\n\s*if \(premierEmail\) \{\s*\n\s*setUtiliserAdminDetecte\(true\);\s*\n\s*setAdminEmail\(premierEmail\);\s*\n\s*\} else \{\s*\n\s*setUtiliserAdminDetecte\(false\);\s*\n\s*\}/,
  );
  // Choisir un autre administrateur détecté décoche la case principale.
  assert.match(
    wizard,
    /setAdminEmail\(email\);\s*\n\s*setUtiliserAdminDetecte\(false\);/,
  );
});

test("wizard : le type de site détecté pré-remplit la sélection une fois connu", () => {
  // La reponse du backend est eclairee dans validerAnalyseDepot : type_site
  // est additif (absent => valeur null, rapport non invalide).
  assert.match(wizard, /estObjet\(data\.type_site\)/);
  assert.match(wizard, /valeur: valeurTypeSiteBrute === "boutique"/);
  // Une fois le rapport connu, une valeur non nulle pre-remplit le type de site.
  assert.match(
    wizard,
    /if \(rapport\.typeSite\.valeur\) \{\s*\n\s*setSiteType\(rapport\.typeSite\.valeur\);/,
  );
  // Aucune valeur claire (null) => aucune pre-selection forcee.
  assert.doesNotMatch(wizard, /setSiteType\(rapport\.typeSite\.valeur \?\?/);
  // L'utilisateur conserve la main : la selection reste un groupe de boutons
  // modifiables, et la fiche « Type du site existant » garde son libelle.
  assert.match(wizard, /Type du site existant/);
  assert.match(wizard, /aria-pressed=\{siteType === item\.id\}/);
});

test("wizard : le volet Analyse est purement textuel, sans dépendance externe ni badge", () => {
  const debut = wizard.indexOf("<h3>Analyse du dépôt</h3>");
  const fin = wizard.indexOf("<h3>Accès</h3>");
  assert.notEqual(debut, -1, "la section Analyse du dépôt existe");
  assert.ok(fin > debut, "la section Analyse du dépôt précède le bloc Accès");
  const section = wizard.slice(debut, fin);
  // Aucune ressource ou appel externe en dur : l'UI interroge uniquement la
  // route serveur (liens dynamiques vers le projet Vercel mis de côté).
  assert.doesNotMatch(section, /https?:\/\//);
  // Aucun badge « fr-EE » ni composant de badge dans ce flux : que du texte.
  assert.doesNotMatch(section, /badge/i);
  assert.doesNotMatch(wizard, /fr-EE/i);
  // Le volet ne s'appuie que sur des composants internes (@/components/ui),
  // aucun élément DOM ou test de rendu impliqué ici.
  const importUi = wizard.match(/import \{[^}]*\} from "@\/components\/ui";/);
  assert.ok(importUi, "l'import depuis @/components/ui existe");
  assert.match(importUi[0], /EtatVide/);
  assert.match(importUi[0], /ChargementConsole/);
  // Le bouton « Analyser le dépôt » a disparu avec le déclenchement automatique.
  assert.doesNotMatch(wizard, /<Bouton\b/);
  // Quand l'analyse échoue, un « Réessayer » discret (text-button) reste.
  assert.match(wizard, /className="text-button" type="button" onClick=\{\(\) => void analyserDepot\(\)\}>/);
});
