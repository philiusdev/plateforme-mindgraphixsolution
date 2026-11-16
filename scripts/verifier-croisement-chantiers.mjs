/**
 * Detecte les fichiers qu'au moins deux chantiers modifient en meme temps.
 *
 * Les douze chantiers paralleles travaillent dans des worktrees distincts
 * bases sur la meme branche. Une divergence texte qui n'echoue pas est un
 * conflit semantique deguise : deux agents reecrivent le meme fichier depuis
 * la meme base, et aucun des deux ne verra l'autre a la fusion. Ce script
 * repond a la question posee AVANT la fusion : « quels fichiers partagent-ils
 * ? », pas « quelle est la bonne version ? ». Il n'ecrit rien, ne decide rien,
 * et la reponse change toutes les minutes : il sert de sonde, pas d'oracle.
 *
 * Pour chaque sous-repertoire de `--repertoire` qui est un worktree git sur une
 * branche distincte de la reference, il rassemble :
 *
 *   - les fichiers commis depuis `merge-base(ref, HEAD)` (etat de la branche) ;
 *   - les fichiers modifies ou non suivis dans son arbre de travail (etat en
 *     cours), y compris les fichiers encore non commites par son agent.
 *
 * Un chemin apparaissant dans au moins deux chantiers est declare « collision",
 * avec le statut de chaque branche (M modifie, A ajoute, D supprime, ? non
 * suivi). `node_modules` et `.next` sont toujours exclus.
 *
 * Usage :
 *   node scripts/verifier-croisement-chantiers.mjs --repertoire=<dossier> [--ref=origin/master] [--verbeux]
 *
 * Exemple :
 *   node scripts/verifier-croisement-chantiers.mjs --repertoire=../mgs-agents
 */

import { execFileSync } from "node:child_process";
import { existsSync, readdirSync, statSync } from "node:fs";
import { join, resolve } from "node:path";
import process from "node:process";

const args = process.argv.slice(2);
const option = (nom, defaut) => {
  const brut = args.find((arg) => arg.startsWith(`--${nom}=`));
  return brut ? brut.slice(nom.length + 3) : defaut;
};
const verbeux = args.includes("--verbeux");
const repertoire = option("repertoire", null);
const ref = option("ref", "origin/master");

if (!repertoire) {
  console.error("Usage : node scripts/verifier-croisement-chantiers.mjs --repertoire=<dossier> [--ref=origin/master] [--verbeux]");
  process.exit(1);
}
const racine = resolve(repertoire);
if (!existsSync(racine) || !statSync(racine).isDirectory()) {
  console.error(`Repertoire introuvable : ${racine}`);
  process.exit(2);
}

const IGNORES = /(^|\/)(node_modules|\.next|\.vercel|\.git)(\/|$)/;

function git(chemin, ...argv) {
  return execFileSync("git", ["-C", chemin, ...argv], {
    encoding: "utf8",
    stdio: ["ignore", "pipe", "pipe"],
  });
}

function brancheDe(chemin) {
  try {
    return git(chemin, "branch", "--show-current").trim();
  } catch {
    return "";
  }
}

function fichiersDeLaBranche(chemin) {
  const fichiers = new Map();
  try {
    const base = git(chemin, "merge-base", ref, "HEAD").trim();
    const commites = git(chemin, "diff", "--name-only", `${base}..HEAD`);
    for (const cheminFichier of commites.split("\n")) {
      const clean = cheminFichier.trim();
      if (clean && !IGNORES.test(clean)) fichiers.set(clean, "A/M");
    }
  } catch {
    // branche sans base commune avec la reference : rien de comparable, on ignore.
  }
  const etat = git(chemin, "status", "--porcelain", "-uall");
  for (const ligne of etat.split("\n")) {
    if (!ligne.trim()) continue;
    const statut = ligne.slice(0, 2).trim();
    const cheminFichier = ligne.slice(3).trim();
    if (!cheminFichier || IGNORES.test(cheminFichier)) continue;
    fichiers.set(cheminFichier, statut.startsWith("?") ? "?" : statut);
  }
  return fichiers;
}

const chantiers = [];
for (const entree of readdirSync(racine)) {
  const chemin = join(racine, entree);
  try {
    if (!statSync(chemin).isDirectory()) continue;
    if (!existsSync(join(chemin, ".git"))) continue;
  } catch {
    continue;
  }
  const branche = brancheDe(chemin);
  if (!branche) continue;
  chantiers.push({ nom: entree, branche, fichiers: fichiersDeLaBranche(chemin) });
}

if (chantiers.length === 0) {
  console.error(`Aucun worktree git trouve sous ${racine}.`);
  process.exit(2);
}

const parFichier = new Map();
for (const chantier of chantiers) {
  for (const [cheminFichier, statut] of chantier.fichiers) {
    if (!parFichier.has(cheminFichier)) parFichier.set(cheminFichier, []);
    parFichier.get(cheminFichier).push({ nom: chantier.nom, statut });
  }
}

const collisions = [...parFichier.entries()]
  .filter(([, liste]) => liste.length > 1)
  .sort(([cheminA, listeA], [cheminB, listeB]) => listeB.length - listeA.length || cheminA.localeCompare(cheminB));
const seuls = [...parFichier.entries()].filter(([, liste]) => liste.length === 1);

console.log(`Croisement des chantiers sous ${racine} (ref : ${ref}, ${new Date().toISOString()})`);
console.log(`${chantiers.length} chantiers, ${parFichier.size} fichiers distincts.`);
console.log("");
if (collisions.length === 0) {
  console.log("Aucune collision : chaque fichier n'est touche que par un seul chantier.");
} else {
  console.log(`${collisions.length} fichier(s) touche(s) par au moins deux chantiers :`);
  for (const [cheminFichier, liste] of collisions) {
    console.log(`\n${cheminFichier}`);
    for (const { nom, statut } of [...liste].sort((a, b) => a.nom.localeCompare(b.nom))) {
      console.log(`  ${statut.padStart(2)} ${nom}`);
    }
  }
}
console.log("");
console.log(`${seuls.length} fichier(s) touche(s) par un seul chantier.`);
if (verbeux) {
  console.log("");
  for (const [cheminFichier, liste] of [...seuls].sort(([a], [b]) => a.localeCompare(b))) {
    console.log(`  ${cheminFichier} — ${liste[0].nom}`);
  }
}
