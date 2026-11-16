#!/usr/bin/env node
/**
 * Test de charge leger LOCAL — /connexion et /api/health en priorite.
 *
 * Ce que ce script est, et ce qu'il n'est pas :
 *   - un sondage borne : N requetes GET, une concurrence faible, une
 *     mesure du TTFB (delai de la premiere reponse, corps exclu) et du
 *     temps total, rapportes a la console et en CSV ;
 *   - il REFUSE toute URL qui n'est pas localhost (127.0.0.1, ::1 ou un
 *     hote en .localhost) : aucune mesure accidentelle ou volontaire ne
 *     peut partir vers la production ou un autre hote ;
 *   - les codes tenus pour un succes sont 2xx/3xx par defaut, ajustables
 *     avec --codes (utile pour /api/health sur un build sans Supabase, ou
 *     la 503 EST la bonne reponse) ;
 *   - chaque requete porte un delai de 30 s ;
 *   - il n'ecrit RIEN de lui-meme dans le depot : le CSV est optionnel
 *     (--csv=<fichier>, visez /tmp/...), et la ligne synthetique stdout
 *     existe pour les scripts ;
 *   - la keep-alive HTTP est celle d'undici (fetch global de Node 22) :
 *     le pool reutilise les connexions entre requetes voisines sur la
 *     meme origine, la concurrence demandee ne depasse donc pas le nombre
 *     de connexions ouvertes.
 *
 * Usage :
 *   node tests/charge/charge-leger.mjs --chemin=/connexion
 *   node tests/charge/charge-leger.mjs --chemin=/api/health --n=50 --concurrency=5
 *   node tests/charge/charge-leger.mjs --chemin=/api/health --base=http://localhost:3100 --codes=200,503
 *   node tests/charge/charge-leger.mjs --chemin=/connexion --base=http://localhost:3100 --csv=/tmp/charge-connexion.csv
 *
 * Prerequis : Node >= 22. Contre un build local : `npm run build && npm start`.
 */

import { performance } from "node:perf_hooks";
import { writeFileSync } from "node:fs";
import process from "node:process";

const VERSION_NODE_MAJEURE = Number(process.versions.node.split(".")[0]);
if (VERSION_NODE_MAJEURE < 22) {
  console.error(`Node >= 22 requis (detecte : ${process.version}).`);
  process.exit(2);
}

const DELAI_REQUETE_MS = 30_000;
const HOTES_LOCAUX = new Set(["localhost", "127.0.0.1", "::1", "[::1]"]);

function estLocal(url) {
  const hote = url.hostname.toLowerCase();
  return HOTES_LOCAUX.has(hote) || hote.endsWith(".localhost");
}

function analyserCodes(texte) {
  const codes = new Set();
  for (const part of texte.split(",")) {
    const morceau = part.trim();
    const intervalle = morceau.match(/^(\d{3})-(\d{3})$/);
    if (intervalle) {
      for (let code = Number(intervalle[1]); code <= Number(intervalle[2]); code += 1) codes.add(code);
    } else if (/^\d{3}$/.test(morceau)) {
      codes.add(Number(morceau));
    } else {
      faille(`--codes invalide : « ${morceau} » (attendu : liste de codes, ex. 200,503 ou 200-399).`);
    }
  }
  return codes;
}

/** Plage par defaut : 2xx et 3xx. */
const CODES_PAR_DEFAUT = analyserCodes("200-399");

function analyserArguments(argv) {
  const options = { base: "http://localhost:3000", chemin: null, n: 50, concurrency: 5, csv: null, secours: true, codes: CODES_PAR_DEFAUT, codesTexte: "200-399" };
  for (const arg of argv) {
    if (arg === "--sans-secours") { options.secours = false; continue; }
    const egal = arg.indexOf("=");
    if (egal === -1 || !arg.startsWith("--")) {
      console.error(`Argument inattendu : ${arg}`);
      process.exit(2);
    }
    const cle = arg.slice(2, egal);
    const valeur = arg.slice(egal + 1);
    switch (cle) {
      case "base": options.base = valeur; break;
      case "chemin": options.chemin = valeur; break;
      case "n": options.n = Number(valeur); break;
      case "concurrency": options.concurrency = Number(valeur); break;
      case "csv": options.csv = valeur; break;
      case "codes": options.codes = analyserCodes(valeur); options.codesTexte = valeur; break;
      default:
        console.error(`Option inconnue : --${cle} (options : --base --chemin --n --concurrency --csv --codes --sans-secours)`);
        process.exit(2);
    }
  }
  return options;
}

function faille(message) {
  console.error(`ERREUR — ${message}`);
  process.exit(2);
}

const options = analyserArguments(process.argv.slice(2));

if (!options.chemin || !options.chemin.startsWith("/")) {
  faille("--chemin=/... est obligatoire (ex. --chemin=/connexion).");
}
if (!Number.isFinite(options.n) || options.n < 1 || !Number.isInteger(options.n)) {
  faille("--n doit etre un entier >= 1.");
}
if (!Number.isFinite(options.concurrency) || options.concurrency < 1 || !Number.isInteger(options.concurrency)) {
  faille("--concurrency doit etre un entier >= 1.");
}

let base;
try {
  base = new URL(options.base);
} catch {
  faille(`--base invalide : ${options.base}`);
}
if (base.protocol !== "http:" && base.protocol !== "https:") {
  faille(`--base doit etre http:// ou https:// (recu : ${base.protocol}//)`);
}
if (!estLocal(base)) {
  faille(
    `REFUS : --base doit viser localhost (localhost, 127.0.0.1, ::1 ou *.localhost). ` +
      `Recu : ${base.hostname}. Cette mesure ne part jamais vers un hote distant.`,
  );
}

const urlCible = new URL(options.chemin, base);
if (!estLocal(urlCible)) {
  faille(`REFUS : l'URL finale (${urlCible}) n'est pas localhost.`);
}

async function mesurer(numero) {
  const depart = performance.now();
  try {
    const reponse = await fetch(urlCible, {
      headers: { accept: "text/html,application/json;q=0.9,*/*;q=0.8" },
      redirect: "follow",
      signal: AbortSignal.timeout(DELAI_REQUETE_MS),
    });
    const ttfbMs = performance.now() - depart;
    await reponse.arrayBuffer();
    const totalMs = performance.now() - depart;
    return { numero, ttfbMs, totalMs, status: reponse.status, erreur: null };
  } catch (erreur) {
    const totalMs = performance.now() - depart;
    // undici enveloppe l'echec reseau dans un TypeError "fetch failed" dont la
    // cause porte le vrai code : ECONNREFUSED, ENOTFOUND, TimeoutError...
    const nom = erreur?.cause?.code ?? erreur?.name ?? "Erreur";
    return { numero, ttfbMs: null, totalMs, status: null, erreur: nom };
  }
}

function percentile(ordonnee, p) {
  if (ordonnee.length === 0) return null;
  const index = Math.min(ordonnee.length - 1, Math.ceil((p / 100) * ordonnee.length) - 1);
  return ordonnee[index];
}

function moyen(ordonnee) {
  if (ordonnee.length === 0) return null;
  return ordonnee.reduce((a, b) => a + b, 0) / ordonnee.length;
}

const formater = (valeur) => (valeur === null ? "—" : `${valeur.toFixed(1)} ms`);

// Une requete d'echauffement, hors mesures : reveille le serveur (compilation
// a la demande en dev) sans fausser le premier percentile.
if (options.secours) {
  const secours = await mesurer(-1);
  console.error(`echauffement : HTTP ${secours.status ?? secours.erreur} en ${secours.totalMs.toFixed(1)} ms (hors mesures)`);
}

const resultats = new Array(options.n);
let prochain = 0;
const departGlobal = performance.now();
await Promise.all(
  Array.from({ length: Math.min(options.concurrency, options.n) }, async () => {
    while (prochain < options.n) {
      const numero = prochain;
      prochain += 1;
      resultats[numero] = await mesurer(numero);
    }
  }),
);
const dureeTotaleMs = performance.now() - departGlobal;

const reussies = resultats.filter((r) => r && r.status !== null && options.codes.has(r.status));
const tatonnees = resultats.filter((r) => r && r.erreur !== null);
const parCode = new Map();
for (const r of resultats) {
  if (!r) continue;
  const cle = r.status === null ? `erreur:${r.erreur}` : String(r.status);
  parCode.set(cle, (parCode.get(cle) ?? 0) + 1);
}

const ttfbs = resultats.filter((r) => r && r.ttfbMs !== null).map((r) => r.ttfbMs).sort((a, b) => a - b);
const totaux = resultats.filter((r) => r && r.totalMs !== null).map((r) => r.totalMs).sort((a, b) => a - b);

console.log(`Cible          : ${urlCible}`);
console.log(`Requetes       : ${options.n} (concurrence ${options.concurrency})`);
console.log(`Succes (codes attendus : ${options.codesTexte}): ${reussies.length}/${options.n}`);
console.log(`Erreurs reseau : ${tatonnees.length}`);
console.log(`Codes          : ${[...parCode.entries()].map(([k, v]) => `${k}×${v}`).join(", ")}`);
console.log(`Duree totale   : ${dureeTotaleMs.toFixed(0)} ms (${((options.n / (dureeTotaleMs / 1000)) || 0).toFixed(1)} req/s)`);
console.log(`TTFB  min/moy  : ${formater(ttfbs[0] ?? null)} / ${formater(moyen(ttfbs))}`);
console.log(`TTFB  p50/p95  : ${formater(percentile(ttfbs, 50))} / ${formater(percentile(ttfbs, 95))}`);
console.log(`TTFB  max      : ${formater(ttfbs.length ? ttfbs[ttfbs.length - 1] : null)}`);
console.log(`Total moy/p95  : ${formater(moyen(totaux))} / ${formater(percentile(totaux, 95))} / ${formater(totaux.length ? totaux[totaux.length - 1] : null)}`);

if (options.csv) {
  const lignes = ["requete,ttfb_ms,total_ms,status,erreur"];
  for (const r of resultats) {
    if (!r) continue;
    lignes.push(
      [r.numero, r.ttfbMs?.toFixed(1) ?? "", r.totalMs.toFixed(1), r.status ?? "", r.erreur ?? ""].join(","),
    );
  }
  writeFileSync(options.csv, `${lignes.join("\n")}\n`);
  console.log(`CSV            : ${options.csv}`);
}

const ligneCsv = [
  "charge",
  urlCible.pathname,
  options.n,
  options.concurrency,
  (moyen(ttfbs) ?? 0).toFixed(1),
  (percentile(ttfbs, 95) ?? 0).toFixed(1),
  (ttfbs.length ? ttfbs[ttfbs.length - 1] : 0).toFixed(1),
  reussies.length,
  tatonnees.length,
].join(",");
console.log(ligneCsv);

if (tatonnees.length > 0 || reussies.length === 0) {
  process.exitCode = 1;
}
