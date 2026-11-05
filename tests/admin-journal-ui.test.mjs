import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";

const journal = readFileSync(new URL("../components/admin-journal.tsx", import.meta.url), "utf8");
const journalStyles = readFileSync(new URL("../components/admin-journal.module.css", import.meta.url), "utf8");
const sites = readFileSync(new URL("../components/admin/tableau-sites.tsx", import.meta.url), "utf8");
const editor = readFileSync(new URL("../components/admin/editeur-code.tsx", import.meta.url), "utf8");

test("les journaux d’actions sont parcourables dans une liste qui défile", () => {
  assert.match(journal, /className=\{`console-page \$\{styles\.journal\}`\}/);
  assert.match(journalStyles, /\.journal :global\(\.table-wrap\)\s*\{[^}]*max-height:[^}]*overflow:\s*auto/s);
});

test("la création journalisée précise si le client est un site web ou une application mobile", () => {
  assert.match(journal, /function libelleActionEntree/);
  assert.match(journal, /apres\?\.site_type === "application" \? "Application mobile créée" : "Site web créé"/);
  assert.match(journal, /titre: "Qui"/);
  assert.match(journal, /rendu: \(entree\) => \([\s\S]{0,180}entree\.acteur/);
});

test("les menus d’actions de site échappent au découpage du tableau via le portail global", () => {
  assert.match(sites, /import \{ createPortal \} from "react-dom"/);
  assert.match(sites, /createPortal\([\s\S]*className=\{styles\.menuActionsDropdown\}[\s\S]*document\.body/);
  assert.match(editor, /return createPortal\([\s\S]*className=\{styles\.voile\}[\s\S]*document\.body/);
});
