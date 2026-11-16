import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";

import { serialiserCsv, serialiserLigneCsv } from "../lib/admin-csv.ts";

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

test("sérialise une ligne isolée avec la même protection pour les exports en flux", () => {
  assert.equal(serialiserLigneCsv(["=SUM(1,1)", "client; test"]), '"\'=SUM(1,1)";"client; test"');
});

test("neutralise les formules usuelles : =cmd, +SUM, -2+3, @EVIL", () => {
  assert.equal(
    serialiserCsv(["Champ"], [["=cmd"], ["+SUM(A1:A2)"], ["-2+3"], ["@EVIL"]]),
    '\uFEFF"Champ"\r\n"\'=cmd"\r\n"\'+SUM(A1:A2)"\r\n"\'-2+3"\r\n"\'@EVIL"',
  );
});

test("neutralise une tabulation ou un retour chariot en tête de cellule", () => {
  assert.equal(serialiserLigneCsv(["\t=1+1"]), '"\'\t=1+1"');
  assert.equal(serialiserLigneCsv(["\r\n=1+1"]), '"\'\r\n=1+1"');
  assert.equal(serialiserLigneCsv(["\t"]), '"\'\t"');
});

test("les champs ordinaires ne sont pas préfixés", () => {
  assert.equal(
    serialiserLigneCsv(["Texte", "total-2026", "100,5", "", "a = b", "client+1"]),
    '"Texte";"total-2026";"100,5";"";"a = b";"client+1"',
  );
});

test("l’export du journal porte la page affichée, jamais tout le journal", () => {
  const exportCsv = readFileSync(
    new URL("../components/admin/export-csv.ts", import.meta.url),
    "utf8",
  );
  assert.match(exportCsv, /import \{ serialiserCsv \} from "@\/lib\/admin-csv"/);
  assert.match(exportCsv, /export function exporterListeCsv/);
  const journal = readFileSync(new URL("../components/admin-journal.tsx", import.meta.url), "utf8");
  // Le nom de fichier porte la page : un export n'existe que pour la page
  // affichée, et sa pagination est dans le nom lui-même.
  assert.match(journal, /exporterListeCsv\(\s*`journal-administration-page-\$\{pagination\.page\}`/);
  assert.match(journal, /if \(!aJour \|\| erreurCourante \|\| !entrees\.length\) return;/);
  // En-tête BOM UTF-8 : porté par serialiserCsv, vérifié par les tests ci-dessus.
  assert.match(journal, /Exporter en CSV \(\{aJour \? entrees\.length : 0\}\)/);
});
