import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";

const tableauDeBord = readFileSync(
  new URL("../components/admin-dashboard.tsx", import.meta.url),
  "utf8",
);
const styles = readFileSync(
  new URL("../components/admin-dashboard.module.css", import.meta.url),
  "utf8",
);
const stylesGlobaux =
  readFileSync(new URL("../app/globals.css", import.meta.url), "utf8") +
  // La coque dashboard vit dans console.css depuis la scission de la connexion.
  readFileSync(new URL("../app/console.css", import.meta.url), "utf8");

test("la navigation de bureau se replie avec un bouton nomme et un etat lisible", () => {
  assert.match(tableauDeBord, /data-navigation-repliee=\{navigationRepliee \? "true" : undefined\}/);
  assert.match(tableauDeBord, /aria-label="Navigation compacte"/);
  assert.match(tableauDeBord, /aria-pressed=\{navigationRepliee\}/);
});

test("le mode replie conserve les icones et ne s'applique pas a la barre mobile", () => {
  assert.match(styles, /\.navigationConsole\[data-repliee="true"\] :global\(\.tabs button\)/);
  assert.match(styles, /@media \(min-width: 901px\) \{[\s\S]*?\.boutonReductionNavigation/);
  assert.match(stylesGlobaux, /@media \(min-width: 901px\) \{[\s\S]*?\.dashboard\[data-navigation-repliee="true"\]/);
});

test("la feuille mobile de navigation isole le focus et le rend a sa fermeture", () => {
  assert.match(tableauDeBord, /role=\{feuilleSections \? "dialog" : undefined\}/);
  assert.match(tableauDeBord, /aria-modal=\{feuilleSections \|\| undefined\}/);
  assert.match(tableauDeBord, /className=\{styles\.zoneConsole\} inert=\{feuilleSections\}/);
  assert.match(tableauDeBord, /querySelector<HTMLElement>\('\[role="tab"\]\[aria-selected="true"\]'\)\?\.focus\(\)/);
  assert.match(tableauDeBord, /evenement\.key === "Escape"[\s\S]{0,220}boutonSectionsRef\.current\?\.focus\(\)/);
  assert.match(tableauDeBord, /evenement\.key !== "Tab"[\s\S]{0,700}dernier\.focus\(\)[\s\S]{0,250}premier\.focus\(\)/);
  assert.match(tableauDeBord, /window\.matchMedia\("\(max-width: 900px\)"\)/);
  assert.match(tableauDeBord, /surChangementFenetre[\s\S]{0,120}if \(!evenement\.matches\) setFeuilleSections\(false\)/);
});

test("topbar a <= 1180 px : cluster droit en colonne auto, une seule reserve bas de barre", () => {
  assert.match(
    styles,
    /@media \(max-width: 1180px\) \{[\s\S]*?\.topbar\s*\{[^}]*grid-template-columns:\s*repeat\(2, minmax\(0, 1fr\)\) auto/s,
  );
  // La reserve pour la barre basse mobile vit dans le module dashboard ;
  // le global ne la double plus (~140 px cumulees pour une barre ~60 px).
  assert.match(styles, /\.zoneConsole\s*\{[^}]*padding-bottom:\s*calc\(var\(--console-degagement-barre-basse\) \+ env\(safe-area-inset-bottom\)\)/s);
  assert.doesNotMatch(stylesGlobaux, /padding-bottom:\s*calc\(var\(--cible-tactile\) \+ var\(--espace-5\)/);
});

test("la coquille partage les tokens de rythme et de focus", () => {
  assert.match(styles, /\.topbar\s*\{[^}]*gap:\s*var\(--espace-4\)/s);
  assert.match(
    styles,
    /\.contenuConsole\s*\{[^}]*padding:\s*var\(--espace-5\) var\(--espace-5\) var\(--espace-6\)/s,
  );
  assert.match(
    styles,
    /\.barreOutils :global\(\.button-secondary\)\s*\{[^}]*min-height:\s*var\(--cible-tactile\)/s,
  );
  assert.match(
    styles,
    /\.boutonSections\s*\{[^}]*width:\s*var\(--cible-tactile\)[^}]*height:\s*var\(--cible-tactile\)/s,
  );
  assert.match(
    styles,
    /\.navigationConsole\[data-sections-ouvertes="true"\]\s*\{[^}]*border-radius:\s*var\(--rayon\) var\(--rayon\) 0 0/s,
  );
  assert.doesNotMatch(styles, /outline:\s*2px solid var\(--primary\)/);
});
