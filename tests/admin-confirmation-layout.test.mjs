import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";

const confirmation = readFileSync(new URL("../components/ui/confirmation.tsx", import.meta.url), "utf8");
const consoleStyles = readFileSync(new URL("../app/console.css", import.meta.url), "utf8");

test("confirmation scrollable quand elle depasse la hauteur disponible", () => {
  assert.match(consoleStyles, /\.ui-boite\s*\{[^}]*max-height:\s*calc\(100dvh - 40px\)[^}]*overflow-y:\s*auto/s);
});

test("confirmation bloque le defilement de page et restaure son etat precedent", () => {
  assert.match(confirmation, /if \(!ouvert\) return;[\s\S]*const overflowPrecedent = document\.body\.style\.overflow;[\s\S]*document\.body\.style\.overflow = "hidden";[\s\S]*return \(\) => \{[\s\S]*document\.body\.style\.overflow = overflowPrecedent/);
});

test("toasts restent au-dessus de la navigation basse sur tablette et mobile", () => {
  assert.match(consoleStyles, /@media \(max-width:\s*900px\)\s*\{[^}]*body:has\(main\.dashboard\) \.ui-toast-region\s*\{[^}]*bottom:\s*calc\(var\(--console-degagement-barre-basse\) \+ env\(safe-area-inset-bottom\) \+ 16px\)/s);
});
