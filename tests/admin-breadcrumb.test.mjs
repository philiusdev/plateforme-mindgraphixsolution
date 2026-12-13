import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";

const tableauDeBord = readFileSync(
  new URL("../components/admin-dashboard.tsx", import.meta.url),
  "utf8",
);
const filAriane = readFileSync(
  new URL("../components/ui/fil-ariane.tsx", import.meta.url),
  "utf8",
);

test("le bandeau affiche le contexte et l'onglet courant dans le fil d'Ariane", () => {
  // Sous-onglet ouvert : la famille nomme le premier niveau ; sinon le
  // centre de controle reste le contexte. L'onglet courant ferme toujours.
  assert.match(tableauDeBord, /familleCourante\.defaut !== onglet[\s\S]*?\{ libelle: familleCourante\.label \}[\s\S]*?\{ libelle: libelleOnglet \}/);
  assert.match(tableauDeBord, /\{ libelle: "Centre de contrôle" \}, \{ libelle: libelleOnglet \}/);
  assert.match(tableauDeBord, /<FilAriane elements=\{filAriane\} \/>/);
  assert.match(filAriane, /aria-label="Fil d'Ariane"/);
  assert.match(filAriane, /aria-current="page"/);
});

test("le fil d'Ariane utilise les jetons partages, pas des styles en ligne", () => {
  assert.match(filAriane, /className="ui-breadcrumb"/);
  assert.doesNotMatch(filAriane, /style=\{\{/);
});
