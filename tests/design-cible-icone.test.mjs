import assert from "node:assert/strict";
import { createRequire } from "node:module";
import { readFileSync } from "node:fs";
import test from "node:test";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import ts from "typescript";

/* Preuve automatisée de l'audit tactile : un bouton icône sans libellé,
   partagé par toute la console, ne descend jamais sous une cible de 44 × 44 px.
   La taille vit dans `app/globals.css` (`--cible-tactile: 44px`) ; la règle
   `.ui-bouton--icone` est lue depuis la source, le composant `Bouton` est
   transpilé et rendu pour prouver que la classe est bien emise. */

const sourceBouton = readFileSync(
  new URL("../components/ui/bouton.tsx", import.meta.url),
  "utf8",
);
const cssGlobal = readFileSync(
  new URL("../app/globals.css", import.meta.url),
  "utf8",
);
const cssConsole = readFileSync(
  new URL("../app/console.css", import.meta.url),
  "utf8",
);
const menuOptions = readFileSync(
  new URL("../components/admin/menu-options.module.css", import.meta.url),
  "utf8",
);
const menuCompte = readFileSync(
  new URL("../components/admin/menu-compte.module.css", import.meta.url),
  "utf8",
);
const cloche = readFileSync(
  new URL("../components/admin/centre-notifications.module.css", import.meta.url),
  "utf8",
);
const vues = readFileSync(
  new URL("../components/admin/vues.module.css", import.meta.url),
  "utf8",
);

const output = ts.transpileModule(sourceBouton, {
  compilerOptions: {
    jsx: ts.JsxEmit.ReactJSX,
    module: ts.ModuleKind.CommonJS,
    target: ts.ScriptTarget.ES2020,
  },
}).outputText;
const compiled = { exports: {} };
new Function("require", "exports", "module", output)(
  createRequire(import.meta.url),
  compiled.exports,
  compiled,
);
const { Bouton } = compiled.exports;

const ICONE = createElement("svg", { viewBox: "0 0 24 24", "aria-hidden": "true" });

function pxDepuisVar(nom, css) {
  const m = css.match(new RegExp(`${nom}:\\s*(\\d+)px`));
  return m ? Number(m[1]) : null;
}

test("le bouton icône sans libellé reçoit la classe de cible tactile", () => {
  assert.match(sourceBouton, /ui-bouton--icone/);
  assert.match(sourceBouton, /icone\s*&&\s*!contenu/);

  const html = renderToStaticMarkup(createElement(Bouton, { icone: ICONE, "aria-label": "Option" }));
  assert.match(html, /class="[^"]*ui-bouton--icone/);
});

test("un bouton icône AVEC libellé ne reçoit pas la classe", () => {
  const html = renderToStaticMarkup(
    createElement(Bouton, { icone: ICONE }, "Enregistrer"),
  );
  assert.doesNotMatch(html, /ui-bouton--icone/);
});

test("la règle .ui-bouton--icone impose 44 × 44 px minimum dans globals.css", () => {
  const cible = pxDepuisVar("--cible-tactile", cssGlobal);
  assert.equal(cible, 44, "--cible-tactile doit valoir 44px dans :root");

  const regle = cssGlobal.match(/\.ui-bouton--icone\s*\{[^}]*\}/);
  assert.ok(regle, "la règle .ui-bouton--icone doit exister dans globals.css");
  const corps = regle[0];
  assert.match(corps, /min-width:\s*var\(--cible-tactile\)/);
  assert.match(corps, /min-height:\s*var\(--cible-tactile\)/);
});

test("les boutons icônes partagés de la console restent à 44 px", () => {
  // Cloche, options, compte et vues : les quatre actions icône-seulement du
  // bandeau commun à toutes les pages de la console.
  assert.match(cloche, /\.bouton\s*\{[^}]*width:\s*var\(--cible-tactile\)/);
  assert.match(cloche, /\.boutonIcone\s*\{[^}]*width:\s*var\(--cible-tactile\)/);
  assert.match(cloche, /\.boutonLu\s*\{[^}]*width:\s*var\(--cible-tactile\)/);
  assert.match(menuOptions, /\.bouton\s*\{[^}]*width:\s*var\(--cible-tactile\)/);
  assert.match(menuOptions, /\.bouton\s*\{[^}]*height:\s*var\(--cible-tactile\)/);
  assert.match(menuCompte, /\.bouton\s*\{[^}]*width:\s*var\(--cible-tactile\)/);
  assert.match(menuCompte, /\.bouton\s*\{[^}]*height:\s*var\(--cible-tactile\)/);
  assert.match(vues, /\.bouton\s*\{[^}]*width:\s*var\(--cible-tactile\)/);
  assert.match(vues, /\.bouton\s*\{[^}]*height:\s*var\(--cible-tactile\)/);
  assert.match(vues, /\.supprimer\s*\{[^}]*min-width:\s*var\(--cible-tactile\)/);
  assert.match(vues, /\.supprimer\s*\{[^}]*min-height:\s*var\(--cible-tactile\)/);
  // Fermeture des bandeaux/toasts et effacement du champ de recherche :
  // regles du tableau de bord authentifie, donc dans app/console.css.
  assert.match(cssConsole, /\.ui-bandeau-fermer\s*\{[^}]*width:\s*var\(--cible-tactile\)/);
  assert.match(cssConsole, /\.ui-recherche-effacer\s*\{[^}]*width:\s*var\(--cible-tactile\)/);
  // Fleches de pagination (glyphicones), pas les numeros textuels.
  assert.match(cssConsole, /\.ui-pagination-btn--fleche\s*\{[^}]*min-width:\s*var\(--cible-tactile\)/);
});
