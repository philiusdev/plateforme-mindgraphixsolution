import assert from "node:assert/strict";
import test from "node:test";

import { serialiserCsv } from "../lib/admin-csv.ts";

test("produit un CSV UTF-8 compatible avec les séparateurs français", () => {
  assert.equal(
    serialiserCsv(["Nom", "Note"], [['Client; A', 'dit "bonjour"']]),
    '\uFEFF"Nom";"Note"\r\n"Client; A";"dit ""bonjour"""',
  );
});

test("neutralise les cellules texte pouvant être interprétées comme une formule", () => {
  assert.equal(
    serialiserCsv(["Valeur"], [["=1+1"], ["  @SUM(A1:A2)"], [null]]),
    '\uFEFF"Valeur"\r\n"\'=1+1"\r\n"\'  @SUM(A1:A2)"\r\n""',
  );
});
