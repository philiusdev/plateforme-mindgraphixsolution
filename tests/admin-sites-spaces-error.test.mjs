import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";

const tableauDeBord = readFileSync(
  new URL("../components/admin-dashboard.tsx", import.meta.url),
  "utf8",
);
const panneauSites = readFileSync(
  new URL("../components/admin/tableau-sites.tsx", import.meta.url),
  "utf8",
);

test("une erreur des espaces dans Sites est signalée et relançable séparément", () => {
  assert.match(tableauDeBord, /onReessayerEspaces=\{\(\) => void lire\(\["tenants"\]\)\}/);
  assert.match(panneauSites, /erreurEspaces && \(\s*<div className="notice error" role="alert">/);
  assert.match(panneauSites, /Réessayer les espaces/);
  assert.match(panneauSites, /desactive=\{busy \|\| chargement\}/);
});

test("l’échec de lecture des espaces ne devient pas un état vide", () => {
  assert.match(
    panneauSites,
    /\(!erreurEspaces \|\| espaces\.length > 0\) && \(\s*<ListeEspaces/,
  );
});
