import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";

import { serialiserCsv, serialiserLigneCsv } from "../lib/admin-csv.ts";

const panneau = readFileSync(
  new URL("../components/admin/panneau-demandes.tsx", import.meta.url),
  "utf8",
);

test("le CSV de la page exportee neutralise =HYPERLINK, +2+3, -2+3 et @SUM", () => {
  assert.equal(
    serialiserCsv(
      ["Valeur"],
      [["=HYPERLINK(\"https://evil.example\")"], ["+2+3"], ["-2+3"], ["@SUM(A1:A2)"]],
    ),
    '\uFEFF"Valeur"\r\n"\'=HYPERLINK(""https://evil.example"")"\r\n"\'+2+3"\r\n"\'-2+3"\r\n"\'@SUM(A1:A2)"',
  );
});

test("aucun prefixe d'echappement n'est consomme entre le debut de la cellule et la formule", () => {
  // Un onglet, un retour chariot ou des espaces avant la formule ne trompent
  // pas la protection : la cellule part avec une apostrophe, comme sans eux.
  for (const prelude of ["\t", "\r\n", "\n", "   ", "\t  "]) {
    const ligne = serialiserLigneCsv([`${prelude}=1+1`, `${prelude}@SUM(A1)`]);
    assert.equal(ligne, `"'${prelude}=1+1";"'${prelude}@SUM(A1)"`);
  }
});

test("les caracteres formulaires isoles sont neutralises, les autres cellules non", () => {
  // Un motif qui commence par une lettre ou un chiffre garde son contenu : la
  // protection ne mange pas les donnees legitimes.
  assert.equal(serialiserLigneCsv(["=", "+", "-", "@", "a=b", "1+1"]), '"\'=";"\'+";"\'-";"\'@";"a=b";"1+1"');
});

test("le BOM UTF-8 est pose et les lignes se terminent par CRLF", () => {
  const csv = serialiserCsv(["Nom", "Note"], [["Client", "note"]]);
  assert.ok(csv.startsWith("\uFEFF"));
  assert.ok(csv.includes("\r\n"));
  assert.ok(!csv.includes("\n\r"));
});

test("l'export des deux files porte un nom de fichier par page affichee", () => {
  // Un export n'est pas la file entiere : le nom de fichier annonce la page
  // d'ou il sort, et le contenu vient des lignes affichees a l'ecran.
  assert.match(panneau, /exporterListeCsv\(\s*`devis-page-\$\{devisPagination\.page\}`/);
  assert.match(panneau, /exporterListeCsv\(\s*`tickets-page-\$\{ticketsPagination\.page\}`/);
  assert.match(panneau, /devisAffiches\.map\(\(devis\) => \[/);
  assert.match(panneau, /ticketsAffiches\.map\(\(ticket\) => \[/);
  assert.match(panneau, /Exporter cette page en CSV/);
});

test("les deux files n'exportent que si des lignes sont affichees", () => {
  // Sans ligne, le bouton est desactive : pas de fichier vide cote telechargement.
  assert.match(panneau, /disabled=\{!devisAffiches\.length \|\| chargement\}/);
  assert.match(panneau, /disabled=\{!ticketsAffiches\.length \|\| chargement\}/);
});
