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
const stylesGlobaux = readFileSync(
  new URL("../app/globals.css", import.meta.url),
  "utf8",
);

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
