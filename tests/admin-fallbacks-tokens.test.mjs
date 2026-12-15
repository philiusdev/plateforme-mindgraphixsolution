import assert from "node:assert/strict";
import { readFileSync, readdirSync } from "node:fs";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import test from "node:test";

/** Rabattage des replis --console-* : les paires dont la valeur resolue est
 *  identique dans les deux themes ne gardent plus de repli ; les paires
 *  divergentes restent listees ici avec leur compte exact. Les valeurs de
 *  reference sont celles de app/globals.css (lot jetons livre), lues telles
 *  quelles : --ink, --fond, --surface, --surface-2, --carte, --carte-border,
 *  --muted, --line et --primary-texte y pointent sur le meme jeton console
 *  dans :root (clair) et sous data-theme sombre, et --font-sans y resout
 *  --police-modele. */

const racine = fileURLToPath(new URL("..", import.meta.url));

function cssComposants(dossier) {
  let sortie = "";
  for (const entree of readdirSync(dossier, { withFileTypes: true })) {
    const chemin = join(dossier, entree.name);
    if (entree.isDirectory()) sortie += cssComposants(chemin);
    else if (entree.name.endsWith(".css")) sortie += readFileSync(chemin, "utf8");
  }
  return sortie;
}

const composants = cssComposants(join(racine, "components"));
const globals = readFileSync(join(racine, "app/globals.css"), "utf8");

function compter(texte, motif) {
  return texte.split(motif).length - 1;
}

/** Paires prouvees equivalentes dans les deux themes : repli rabattu. */
const rabattus = [
  "--console-encre, var(--ink)",
  "--console-fond, var(--fond)",
  "--console-surface, var(--carte)",
  "--console-surface, var(--surface)",
  "--console-surface-2, var(--surface-2)",
  "--console-bord, var(--carte-border)",
  "--console-bord, var(--line)",
  "--console-doux, var(--muted)",
  "--console-accent-texte, var(--primary-texte)",
  "--console-accent, #ff6b00",
];

/** Paires divergentes gardees telles quelles : motif exact et compte. */
const conserves = [
  // 23 depuis le lot design accueil/shell : le compteur « À traiter » de
  // l'accueil prend la pilule pleine sur le meme repli que l'action principale.
  ["--console-accent, var(--primary)", 23],
  ["--console-accent, var(--focus)", 3],
  ["--console-accent-texte, var(--sur-accent)", 2],
  // 5 et 4 depuis le lot design Messages : l'avatar devis passe en teinte
  // encre (distinct de l'agence en accent), ses deux replis accent-texte
  // clair et sombre partent avec lui.
  ["--console-accent-texte, #b33a00", 5],
  ["--console-accent-texte, #ff8a2a", 4],
  ["--console-bord, var(--line-fort)", 11],
  ["--console-danger, var(--danger)", 10],
  // 31 depuis la refonte Messages : la pilule de canal redondante des lignes
  // de conversation (vue mono-canal) a ete retiree, avec son seul usage ici.
  // 30 depuis le lot design Argent : la pastille de statut de l'onglet Argent
  // passe en encre pleine, son repli doux retire.
  ["--console-doux, var(--ink-doux)", 30],
  ["--console-fond, #f5efe5", 1],
  ["--console-succes, var(--success)", 7],
  ["--console-surface, var(--surface-2)", 1],
];

test("aucun repli ne subsiste sur les paires equivalentes prouvees", () => {
  for (const paire of rabattus) {
    assert.equal(compter(composants, `var(${paire})`), 0, paire);
  }
  assert.equal(compter(composants, "var(--police-modele, var(--font-sans))"), 0);
  assert.equal(compter(composants, "var(--police-modele)"), 25);
});

test("les paires divergentes restent presentes avec leur compte exact", () => {
  for (const [paire, attendu] of conserves) {
    assert.equal(compter(composants, `var(${paire})`), attendu, paire);
  }
});

test("la preuve tient a la feuille jetons : alias identiques dans les deux themes", () => {
  for (const alias of [
    ["--ink", "--console-encre"],
    ["--fond", "--console-fond"],
    ["--surface", "--console-surface"],
    ["--surface-2", "--console-surface-2"],
    ["--carte", "--console-surface"],
    ["--carte-border", "--console-bord"],
    ["--muted", "--console-doux"],
    ["--line", "--console-bord"],
    ["--primary-texte", "--console-accent-texte"],
  ]) {
    assert.equal(compter(globals, `${alias[0]}: var(${alias[1]});`), 2, alias[0]);
  }
  assert.equal(compter(globals, "--console-accent: #ff6b00;"), 2);
  assert.match(globals, /--font-sans:\s*var\(--police-modele,/);
});
