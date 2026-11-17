/**
 * Bloque toute commit qui contient
 *  - un fichier de premier niveau à la racine du dépôt qui est un script de
 *    reconnaissance (ex. amp-ref-tmp.mjs, scratch, probe) — jamais autorisé ;
 *  - un bloc `-----BEGIN … PRIVATE KEY-----` ailleurs que dans la brique
 *    de masquage (lib/masquer-secrets.mjs) ou dans le journal
 *    (lib/admin-journal-lecture.ts) — ces deux emplacements portent des
 *    regex de détection, jamais du contenu réel.
 *
 * Usage:
 *   node scripts/verify-hercules-false-positives.mjs
 */
import { readFileSync, readdirSync, existsSync } from "node:fs";
import { join } from "node:path";

const RACINES_A_BLOQUER = [
  "/tmp", "/var/tmp", "/scratch", "/probe", "/inspection",
];

const AUTORISES = new Set([
  "lib/masquer-secrets.mjs",
  "lib/admin-journal-lecture.ts",
  "tests/github-source-safety.test.mjs",   // fake PEMs used to test the guard itself
]);

let echecs = 0;

for (const entry of readdirSync(".")) {
  if (entry.endsWith(".mjs") && /^(scratch|probe|ref|inspection)/i.test(entry)) {
    console.error(`[X] Fichier de reconnaissance interdit à la racine : ${entry}`);
    echecs += 1;
  }
}
for (const suspect of [
  "amp-ref-tmp.mjs",
  "amp-ref.mjs",
  "scratch.mjs",
  "probe.mjs",
]) {
  if (existsSync(suspect)) {
    console.error(`[X] Artefact de reconnaissance versionné : ${suspect}`);
    echecs += 1;
  }
}
function scan(dir) {
  for (const entry of readdirSync(dir, { withFileTypes: true })) {
    if (entry.name.startsWith(".") || entry.name === "node_modules") continue;
    const chemin = join(dir, entry.name);
    if (AUTORISES.has(chemin.replaceAll("\\", "/"))) continue;
    if (entry.isDirectory()) { scan(chemin); continue; }
    if (!entry.name.match(/\.(mjs|js|ts|tsx|md)$/)) continue;
    const texte = readFileSync(chemin, "utf8");
    if (/-----BEGIN [A-Z0-9 ]*PRIVATE KEY-----/.test(texte)) {
      console.error(`[X] Clé privée potentiellement versionnée dans ${chemin}`);
      echecs += 1;
    }
  }
}

scan(".");

if (echecs) {
  console.error(`${echecs} problème(s) interdit(s) dans le dépôt.`);
  process.exit(1);
}
console.log("[OK] Aucun fichier de reconnaissance, aucune clé privée dans le dépôt.");
