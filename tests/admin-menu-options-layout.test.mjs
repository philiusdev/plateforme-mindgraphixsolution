import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";

const styles = readFileSync(
  new URL("../components/admin/menu-options.module.css", import.meta.url),
  "utf8",
);

test("les options gardent le libellé et sa portée sur deux lignes pour éviter le chevauchement", () => {
  assert.match(styles, /\.libelleAction\s*\{[^}]*display:\s*grid;/);
  assert.match(styles, /\.libelleAction > span\s*\{[^}]*overflow-wrap:\s*anywhere;/);
  assert.match(
    styles,
    /\.panneau\s*\{[^}]*width:\s*min\(var\(--ui-menu-width\),\s*calc\(100vw - var\(--ui-space-5\)\)\);/,
  );
});
