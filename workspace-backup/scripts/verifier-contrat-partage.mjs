#!/usr/bin/env node
/**
 * verifier-contrat-partage.mjs — Vérifie la parité byte-à-byte entre le
 * contrat canonique (`plateforme-.../lib/agency-shared-contract.ts`) et toutes
 * ses copies (`contrat-partage.ts`) dans les autres dépôts.
 *
 * Chaque copie porte un bandeau de 21 lignes propres au connecteur, puis le
 * canonique à partir de la ligne 22. Le script compare donc le corps (tail -n
 * +22) de chaque copie au canonique entier. Toute différence est une dérive de
 * contrat : libellés, prix, dates, statuts ou disponibilité du bouton flottant
 * ne parleraient plus le même langage entre la plateforme et un site.
 *
 * Usage :
 *   node scripts/verifier-contrat-partage.mjs
 *   node scripts/verifier-contrat-partage.mjs --corriger   # recopie le canonique
 *
 * Sortie : code 0 si parité parfaite, 1 sinon.
 */
import { readFileSync, writeFileSync, existsSync } from "node:fs";
import { resolve, dirname } from "node:path";
import { fileURLToPath } from "node:url";
import { createHash } from "node:crypto";

const ICI = dirname(fileURLToPath(import.meta.url));
const RACINE = resolve(ICI, "..");

const CANONIQUE = resolve(RACINE, "plateforme-mindgraphixsolution/lib/agency-shared-contract.ts");

const COPIES = [
  "mgs-agency-connector/lib/agency/contrat-partage.ts",
  "mgs-agency-connector/templates/next-generic/lib/agency/contrat-partage.ts",
  "template-boutique-mgs/lib/agency/contrat-partage.ts",
  "site-vitrine-mindgraphixsolution/lib/agency/contrat-partage.ts",
  "friperie-app/lib/agency/contrat-partage.ts",
].map((p) => resolve(RACINE, p));

const BANDEAU_LIGNES = 21;

function sha256(text) {
  return createHash("sha256").update(text).digest("hex");
}

function corpsCopie(contenu) {
  const lignes = contenu.split(/\n/);
  return lignes.slice(BANDEAU_LIGNES).join("\n");
}

function main() {
  const args = process.argv.slice(2);
  const corriger = args.includes("--corriger");

  if (!existsSync(CANONIQUE)) {
    console.error(`Canonique introuvable : ${CANONIQUE}`);
    process.exit(2);
  }
  const canonique = readFileSync(CANONIQUE, "utf8");

  let erreurs = 0;
  const bandeauModele = readFileSync(COPIES[0], "utf8").split(/\n/).slice(0, BANDEAU_LIGNES).join("\n");

  for (const copie of COPIES) {
    if (!existsSync(copie)) {
      console.log(`  ⚠  ${copie} absent — ignoré`);
      continue;
    }
    const contenu = readFileSync(copie, "utf8");
    const corps = corpsCopie(contenu);
    if (corps === canonique) {
      console.log(`  ✅  ${copie.replace(RACINE + "/", "")} — parité parfaite`);
      continue;
    }
    erreurs += 1;
    console.log(`  ❌  ${copie.replace(RACINE + "/", "")} — DÉRIVE`);
    const a = canonique.split("\n");
    const b = corps.split("\n");
    const n = Math.max(a.length, b.length);
    let montre = 0;
    for (let i = 0; i < n && montre < 8; i++) {
      if (a[i] !== b[i]) {
        console.log(`       ligne ${i + 1}:`);
        console.log(`         canonique : ${a[i] ?? "(fin)"}`);
        console.log(`         copie     : ${b[i] ?? "(fin)"}`);
        montre++;
      }
    }
    if (corriger) {
      const nouveau = bandeauModele + "\n" + canonique;
      writeFileSync(copie, nouveau, "utf8");
      console.log(`       → recopié depuis le canonique`);
    }
  }

  console.log("");
  if (erreurs === 0) {
    console.log(`Parité parfaite sur ${COPIES.length} copies. (sha256 canonique = ${sha256(canonique).slice(0, 12)})`);
    process.exit(0);
  } else {
    console.log(`${erreurs} copie(s) en dérive.${corriger ? " Corrigées." : " Lancez avec --corriger pour resynchroniser."}`);
    process.exit(corriger ? 0 : 1);
  }
}

main();
