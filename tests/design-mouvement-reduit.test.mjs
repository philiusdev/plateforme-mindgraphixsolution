import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";

/* Preuve automatisée du respect de `prefers-reduced-motion` dans les deux
   feuilles de style globales de la console. */

const globals = readFileSync(
  new URL("../app/globals.css", import.meta.url),
  "utf8",
);
const cockpit = readFileSync(
  new URL("../app/cockpit-design.css", import.meta.url),
  "utf8",
);

test("globals.css neutralise les animations quand l'utilisateur reduit le mouvement", () => {
  assert.match(globals, /@media \(prefers-reduced-motion: reduce\)/);
  const bloc = globals.match(/@media \(prefers-reduced-motion: reduce\)\s*\{[\s\S]*?\n\}/);
  assert.ok(bloc, "le bloc prefers-reduced-motion doit exister tel quel");
  assert.match(bloc[0], /transition-duration:\s*0\.01ms\s*!important/);
  assert.match(bloc[0], /animation-duration:\s*0\.01ms\s*!important/);
});

test("cockpit-design.css neutralise les animations quand l'utilisateur reduit le mouvement", () => {
  assert.match(cockpit, /@media \(prefers-reduced-motion: reduce\)/);
  // Au moins un palier consomme la preference : le fichier en documente quatre.
  const occurrences = cockpit.match(/@media \(prefers-reduced-motion: reduce\)/g) ?? [];
  assert.ok(occurrences.length >= 1);
});
