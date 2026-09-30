/**
 * Verifie que la sonde de sante et le dossier `supabase/migrations/` disent la
 * meme chose.
 *
 * La sonde compare la version de la base a `DERNIERE_MIGRATION_ATTENDUE`, une
 * constante recopiee dans `app/api/health/route.ts`. Cette recopie peut mentir
 * de deux facons, et aucune des deux ne se voit depuis le navigateur :
 *
 *   - la constante est anterieure a la derniere migration livree : le
 *     deploiement passe pour complet alors qu'il s'est arrete en chemin ;
 *   - la constante ne correspond a aucun fichier : tout le monde est declare
 *     sain sur une base qui ne l'est pas.
 *
 * Ce script lit les deux, sans se connecter a la base : il repond a « les
 * fichiers et la sonde sont-ils coherents ? », pas a « la base est-elle a jour
 * ? ». C'est la sonde qui repond a la seconde question, sur le serveur.
 *
 * Les trous dans la numerotation sont signales sans faire echouer le script :
 * une numerotation discontinue est frequente — une migration annulee avant
 * livraison laisse un numero inutilise — et n'a pas forcement de gravite. Un
 * trou signale une question a poser, pas une panne a corriger d'office.
 *
 * Usage : npm run migrations:verifier
 */

import { readdirSync, readFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

const racine = dirname(dirname(fileURLToPath(import.meta.url)));
const dossierMigrations = join(racine, "supabase", "migrations");
const fichierSonde = join(racine, "app", "api", "health", "route.ts");

const ATTENDUE = /DERNIERE_MIGRATION_ATTENDUE\s*=\s*"(\d+)"/;

function lireVersions() {
  const fichiers = readdirSync(dossierMigrations).filter((nom) => nom.endsWith(".sql"));
  const versions = fichiers
    .map((nom) => ({ version: nom.slice(0, 12), fichier: nom }))
    .sort((a, b) => a.version.localeCompare(b.version));

  const doublons = versions
    .map((entree) => entree.version)
    .filter((version, position, liste) => liste.indexOf(version) !== position);

  return { versions, doublons };
}

/** Trous a l'interieur d'une journee de numerotation. */
function trouverTrous(versions) {
  const parJour = new Map();
  for (const { version } of versions) {
    const jour = version.slice(0, 8);
    const rang = Number(version.slice(8));
    parJour.set(jour, [...(parJour.get(jour) ?? []), rang]);
  }

  const trous = [];
  for (const [jour, rangs] of parJour) {
    const ordonnes = [...rangs].sort((a, b) => a - b);
    for (let i = 1; i < ordonnes.length; i += 1) {
      if (ordonnes[i] !== ordonnes[i - 1] + 1) {
        for (let manquant = ordonnes[i - 1] + 1; manquant < ordonnes[i]; manquant += 1) {
          trous.push(`${jour}${String(manquant).padStart(4, "0")}`);
        }
      }
    }
  }
  return trous;
}

const { versions, doublons } = lireVersions();

if (versions.length === 0) {
  console.error("Aucune migration lue dans supabase/migrations/.");
  process.exit(1);
}

if (doublons.length > 0) {
  console.error(`Numero de migration utilise deux fois : ${[...new Set(doublons)].join(", ")}`);
  process.exit(1);
}

const source = readFileSync(fichierSonde, "utf8");
const mesure = source.match(ATTENDUE);

if (!mesure) {
  console.error(
    "DERNIERE_MIGRATION_ATTENDUE est introuvable dans app/api/health/route.ts : la sonde ne peut plus dire si la base est a jour.",
  );
  process.exit(1);
}

const attendue = mesure[1];
const derniere = versions[versions.length - 1].version;
const existe = versions.some((entree) => entree.version === attendue);

if (!existe) {
  console.error(`La sonde attend la migration ${attendue}, qui n'existe pas dans supabase/migrations/.`);
  console.error(`Derniere migration presente : ${derniere} (${versions[versions.length - 1].fichier}).`);
  process.exit(1);
}

if (attendue !== derniere) {
  console.error(`La sonde attend ${attendue}, mais le depot livre ${derniere}.`);
  console.error("Un deploiement dont la base s'arrete a l'ancienne version serait declare sain.");
  process.exit(1);
}

console.log(`${versions.length} migrations, de ${versions[0].version} a ${derniere}.`);
console.log(`La sonde attend bien ${attendue}, qui est la derniere migration livree.`);

const trous = trouverTrous(versions);
if (trous.length > 0) {
  console.warn("");
  console.warn("Numerotation discontinue — a confirmer, pas a corriger automatiquement :");
  for (const trou of trous) console.warn(`  ${trou} : aucun fichier, aucune migration livree sous ce numero.`);
  console.warn("Si ces migrations ont ete livrees puis retirees, ignorez ce message.");
}

process.exit(0);