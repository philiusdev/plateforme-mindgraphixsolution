import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";

const composant = readFileSync(
  new URL("../components/admin-activite-clients.tsx", import.meta.url),
  "utf8",
);

test("l’activité client distingue une recherche vide d’une période réellement sans données", () => {
  assert.match(composant, /Aucun achat ne correspond à cette recherche\./);
  assert.match(composant, /Aucune action ne correspond à cette recherche\./);
  assert.match(composant, /Aucune action visible pour cette boutique sur la période sélectionnée\./);
  assert.match(composant, /Effacer la recherche/);
  assert.match(composant, /function effacerRechercheActivite\(\)[\s\S]*?setRecherche\(""\)/);
});
