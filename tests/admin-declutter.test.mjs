import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";

const lire = (chemin) => readFileSync(new URL(chemin, import.meta.url), "utf8");

test("declutter : la barre basse mobile fermee montre les six entrees, les sous-entrees vivent dans la feuille", () => {
  const styles = lire("../components/admin-dashboard.module.css");
  assert.match(styles, /\.navigationConsole:not\(\[data-sections-ouvertes="true"\]\) \.sousOngletsOnglets\s*\{\s*display:\s*none/);
  assert.match(styles, /\.navigationConsole:not\(\[data-sections-ouvertes="true"\]\) :global\(\.tabs button\)\s*\{[^}]*flex:\s*1 1 0[^}]*min-width:\s*0/s);
  assert.match(styles, /@media \(max-width: 560px\) \{[\s\S]*?\.navigationConsole:not\(\[data-sections-ouvertes="true"\]\) \.libelleOnglet\s*\{[^}]*clip-path:\s*inset\(50%\)/s);

  const navigation = lire("../components/admin/navigation-onglets.tsx");
  assert.match(navigation, /toutesLesSousEntrees \|\| familleActive\(famille\)/);
  assert.match(navigation, /const ouverte = familleActive\(famille\) \|\| toutesLesSousEntrees;/);
  assert.match(navigation, /onClick=\{\(\) => onChange\(id\)\}/);

  const dashboard = lire("../components/admin-dashboard.tsx");
  assert.match(dashboard, /toutesLesSousEntrees=\{feuilleSections\}/);
});

test("declutter : un titre, une action pleine par ecran touche", () => {
  const accueil = lire("../components/admin/accueil.tsx");
  assert.match(accueil, /lignesTraitement\.map\(\(ligne, position\) => rendreLigneTraitement\(ligne, position === 0\)\)/);
  assert.match(accueil, /principale \? `\$\{styles\.boutonLigne\} \$\{styles\.actionPrincipale\}` : styles\.boutonLigne/);
  // Les mesures indisponibles rendent la meme ligne, jamais en principale,
  // et ne sont pas comptees dans les taches.
  assert.match(accueil, /lignesIndisponibles\.map\(\(ligne\) => rendreLigneTraitement\(ligne, false\)\)/);
  assert.match(accueil, /\{lignesTraitement\.length\}/);
  // Les handlers de l'accueil restent ceux du redesign : seule la classe change.
  assert.match(accueil, /onClick: onReessayer/);
  assert.doesNotMatch(accueil, /Actualisation…/);
  assert.match(accueil, /onClick=\{onExporterRapport\}/);
  assert.match(accueil, /onClick=\{ligne\.action\.onClick\}/);

  const stylesAccueil = lire("../components/admin/accueil.module.css");
  assert.match(stylesAccueil, /\.actionPrincipale\s*\{[^}]*background:\s*var\(--console-accent,\s*var\(--primary\)\)/s);
  assert.match(stylesAccueil, /\.heroActions > button\s*\{[^}]*background:\s*transparent/s);

  const journal = lire("../components/admin-journal.tsx");
  assert.match(journal, /className="ui-bouton-fantome"[\s\S]{0,300}>\s*Réessayer\s*</);
  assert.match(journal, /<button type="submit" className="ui-bouton" disabled=\{chargement\}>\s*\{chargement \? "Filtrage…" : "Filtrer"\}/);
  assert.match(journal, /onClick=\{exporterJournal\}/);
  assert.match(journal, /onClick=\{effacerFiltres\}/);
});

test("declutter : rythme partage des panneaux, indicateurs en retrait, connexion hors perimetre", () => {
  const consoleCss = lire("../components/admin/console.module.css");
  assert.match(consoleCss, /\.conteneur\s*\{[^}]*gap:\s*var\(--espace-5\)/s);
  assert.match(consoleCss, /\.kpiValeur\s*\{[^}]*font-size:\s*20px/s);
  assert.match(consoleCss, /\.panneauCorps\s*\{[^}]*gap:\s*var\(--espace-5\)/s);

  const sitesCss = lire("../components/admin/panneau-sites.module.css");
  assert.match(sitesCss, /\.kpiValeur\s*\{[^}]*font-size:\s*20px/s);
  assert.match(sitesCss, /\.filtres\s*\{[^}]*padding:\s*var\(--espace-3\) var\(--espace-4\)/s);

  // Le declutter dashboard vit dans app/console.css depuis la scission qui
  // allege la connexion anonyme : lecture concatenee, assertions inchangees.
  const cockpit = lire("../app/cockpit-design.css") + lire("../app/console.css");
  assert.match(cockpit, /main\.dashboard \.panneau \.record\s*\{\s*padding-block:\s*var\(--espace-4\)/);
  assert.match(cockpit, /main\.dashboard \.panneau \.record \.actions :is\(button, a\)\s*\{\s*min-height:\s*var\(--cible-tactile\)/);
});
