import assert from "node:assert/strict";
import { readdirSync, readFileSync } from "node:fs";
import path from "node:path";
import test from "node:test";

const RACINE = new URL("..", import.meta.url).pathname;
const ADMIN = path.join(RACINE, "components");

function listeFichiersPanneaux() {
  const resultats = [];
  const racines = [ADMIN, path.join(ADMIN, "admin")];
  for (const racine of racines) {
    for (const entree of readdirSync(racine, { withFileTypes: true })) {
      const chemin = path.join(racine, entree.name);
      if (entree.isFile() && /\.tsx$/.test(entree.name)) resultats.push(chemin);
    }
  }
  return resultats.filter((fichier) => /^(admin[^/]*\.tsx|pan[^.]*\.tsx)$/.test(path.basename(fichier)));
}

/**
 * Extrait le premier tag `<button…>` (y compris le `>` de fermeture) à partir
 * de `debut`, en ignorant les flèches `=>` et en respectant les quotes et les
 * objets JSX. Renvoie `{tag}` ou `null`.
 */
function extractionTagBouton(texte, debut) {
  let i = debut;
  let quote = null;
  let objets = 0;
  while (i < texte.length) {
    const caractere = texte[i];
    if (quote) {
      if (caractere === quote) quote = null;
      i += 1;
      continue;
    }
    if (caractere === '"' || caractere === "'" || caractere === "`") {
      quote = caractere;
      i += 1;
      continue;
    }
    if (caractere === "{") objets += 1;
    else if (caractere === "}") objets -= 1;
    else if (caractere === "=" && texte[i + 1] === ">" && objets === 0) {
      // Flèche JSX des callbacks : ne peut flouner le tag.
      i += 2;
      continue;
    }
    else if (caractere === ">" && objets === 0) {
      return { tag: texte.slice(debut, i + 1) };
    }
    i += 1;
  }
  return null;
}

function boutonsSansType(fichier) {
  const texte = readFileSync(fichier, "utf8");
  const trouves = [];
  for (const debut of [...texte.matchAll(/<button\b/g)].map((m) => m.index + 7)) {
    const extrait = extractionTagBouton(texte, debut);
    if (!extrait) continue;
    if (!/type\s*=/.test(extrait.tag)) trouves.push(extrait.tag.slice(0, 80));
  }
  return trouves;
}

test("panneaux : tous les boutons spécifient un type attribut (button/submit/reset)", () => {
  const anomalie = {};
  for (const fichier of listeFichiersPanneaux()) {
    const sansType = boutonsSansType(fichier);
    if (sansType.length) anomalie[path.basename(fichier)] = sansType;
  }
  assert.deepEqual(anomalie, {}, `boutons sans type attribute : ${JSON.stringify(anomalie)}`);
});

test("panneaux : le type du bouton est toujours dans {button,submit,reset}", () => {
  const typesValides = new Set(["button", "submit", "reset"]);
  const invalides = {};
  for (const fichier of listeFichiersPanneaux()) {
    const texte = readFileSync(fichier, "utf8");
    for (const debut of [...texte.matchAll(/<button\b/g)].map((m) => m.index + 7)) {
      const extrait = extractionTagBouton(texte, debut);
      if (!extrait) continue;
      const type = extrait.tag.match(/type\s*=\s*"([^"]*)"/)?.[1];
      if (type && !typesValides.has(type)) {
        (invalides[path.basename(fichier)] = invalides[path.basename(fichier)] ?? []).push(type);
      }
    }
  }
  assert.deepEqual(invalides, {});
});
