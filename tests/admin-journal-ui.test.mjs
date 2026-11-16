import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";

const journal = readFileSync(new URL("../components/admin-journal.tsx", import.meta.url), "utf8");
const journalStyles = readFileSync(new URL("../components/admin-journal.module.css", import.meta.url), "utf8");
const sites = readFileSync(new URL("../components/admin/tableau-sites.tsx", import.meta.url), "utf8");
const editor = readFileSync(new URL("../components/admin/editeur-code.tsx", import.meta.url), "utf8");

test("l’affichage des horodatages est au fuseau Afrique/Ouagadougou", () => {
  // Le journal se stocke en UTC ; la LECTURE se fait a l'heure de Ouagadougou,
  // pour tous les horodatages rendus par le composant — tableau et tiroir —
  // et pour l'export CSV (« Horodatage Ouagadougou »), l'UTC restant la
  // colonne « Horodatage UTC exact ».
  assert.match(journal, /FUSEAU_AFFICHAGE = "Africa\/Ouagadougou"/);
  assert.match(journal, /timeZone: FUSEAU_AFFICHAGE/);
  assert.match(journal, /timeZoneName: "short"/);
  assert.match(journal, /Horodatage Ouagadougou \(Afrique\/Ouagadougou\)/);
});

test("deux etats distincts : vide « Aucune opération », erreur avec bouton Réessayer", () => {
  // Etat vide : titre parle + action quand des filtres sont actifs. Etat
  // erreur : role="alert" et un bouton qui retente, jamais un tableau vide
  // deguise. Les deux ne coexistent pas.
  assert.match(journal, /titre="Aucune opération"/);
  assert.match(journal, /Effacer les filtres/);
  assert.match(journal, /role="alert"/);
  assert.match(journal, />\s*Réessayer\s*</);
  assert.match(journal, /erreurCourante \? \(/);
  assert.match(journal, /chargement \? \(/);
});

test("pagination visible et compteur d’éléments affiché", () => {
  // La pagination rend le resume accessible et le decompte lisible ; le
  // compteur visible au-dessus d'elle dit combien d'elements sont affiches
  // et combien le journal en compte (estimation marquee comme telle).
  assert.match(journal, /<Pagination/);
  assert.match(journal, /role="status"/);
  assert.match(journal, /élément/);
  assert.match(journal, /affiché/);
  assert.match(journal, /\(estimation\)/);
  // Le compteur d'entete reste derive du total annonce par la route.
  assert.match(journal, /compteur=\{nombreFr\(pagination\.total\)\}/);
});

test("recherche libre : un champ, parametre q, jamais de filtrage client", () => {
  assert.match(journal, /id=\{`\$\{idDetail\}-q`\}/);
  assert.match(journal, /type="search"/);
  assert.match(journal, /placeholder="action, cible ou qui…"/);
  assert.match(journal, /poserFiltre\("q"/);
});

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
