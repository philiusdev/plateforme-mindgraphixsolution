/**
 * Verifie que la sonde de sante et le dossier `supabase/migrations/` disent la
 * meme chose — quand la sonde lit encore Supabase.
 *
 * Historiquement, la sonde comparait la version de la base a
 * `DERNIERE_MIGRATION_ATTENDUE`, une constante recopiee dans
 * `app/api/health/route.ts`. Cette recopie pouvait mentir de deux facons,
 * et aucune des deux ne se voyait depuis le navigateur :
 *
 *   - la constante est anterieure a la derniere migration livree : le
 *     deploiement passe pour complet alors qu'il s'est arrete en chemin ;
 *   - la constante ne correspond a aucun fichier : tout le monde est declare
 *     sain sur une base qui ne l'est pas.
 *
 * Depuis la bascule vers mgs-vps, la sonde `/api/health` ne lit plus la
 * base Supabase du tout : elle sonde `GET /health` de mgs, dont le champ
 * `base` dit si la base de mgs repond. Le schema de verite n'est plus ce
 * dossier de migrations, mais celui de mgs-vps. Le dossier `supabase/` a
 * ensuite ete entierement supprime du depot : quand il est absent, ce
 * script verifie seulement que la sonde n'attend plus aucune migration
 * livree par ce depot, puis sort sans erreur. Si le dossier est present,
 * il continue d'inventorier les fichiers livres (doublons, trous), sans
 * exiger la constante dans la sonde : son absence est l'etat attendu, pas
 * une erreur. Si la constante reapparait un jour dans la sonde, elle est
 * a nouveau controlee ci-dessous.
 *
 * Les trous dans la numerotation sont signales sans faire echouer le script :
 * une numerotation discontinue est frequente — une migration annulee avant
 * livraison laisse un numero inutilise — et n'a pas forcement de gravite. Un
 * trou signale une question a poser, pas une panne a corriger d'office.
 *
 * Usage : npm run migrations:verifier
 */

import { existsSync, readdirSync, readFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

const racine = dirname(dirname(fileURLToPath(import.meta.url)));
const dossierMigrations = join(racine, "supabase", "migrations");
const fichierSonde = join(racine, "app", "api", "health", "route.ts");

const ATTENDUE = /DERNIERE_MIGRATION_ATTENDUE\s*=\s*"(\d+)"/;

/**
 * Numerots reserves : des trous dont la raison est etablie.
 *
 * Un trou declare ici cesse d'etre une question posee a chaque build. Le motif
 * est obligatoire dans la valeur : un trou sans raison redonne exactement le
 * travail que la liste est censee eviter, et le debut de la phrase doit dire ce
 * qui a ete verifie, pas ce qu'on suppose.
 *
 * `202609290009` n'a jamais existe. `git log --all --diff-filter=AD --name-only`
 * ne trouve aucun fichier ajoute ni supprime sous ce numero, sur aucune branche :
 * la migration a ete preparee puis abandonnee avant d'etre commitee, et
 * `202609290008_site_admins.sql` a ete livree juste apres. Le trou est donc
 * definitif, pas un fichier manquant.
 *
 * Ajouter un numero ici se fait quand la raison est verifiable — pas pour faire
 * disparaitre un avertissement.
 */
const NUMEROTS_RESERVES = {
  202609290009:
    "migration preparee puis abandonnee avant livraison ; aucun fichier ajoute ni supprime sous ce numero, sur aucune branche (`git log --all --diff-filter=AD`). Le suivant est 202609290008_site_admins.sql.",
};

function lireVersions() {
  if (!existsSync(dossierMigrations)) return { versions: [], doublons: [] };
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
  if (!existsSync(dossierMigrations)) {
    // Etat attendu apres la suppression du dossier `supabase/` : la sonde
    // ne doit plus attendre de migration livree par ce depot.
    if (ATTENDUE.test(readFileSync(fichierSonde, "utf8"))) {
      console.error(
        "La sonde attend une migration, mais le dossier supabase/migrations/ a ete supprime.",
      );
      process.exit(1);
    }
    console.log(
      "Dossier supabase/migrations/ absent (sortie de Supabase) : aucune migration a verifier, sonde mgs-vps seule fait foi.",
    );
    process.exit(0);
  }
  console.error("Aucune migration lue dans supabase/migrations/.");
  process.exit(1);
}

if (doublons.length > 0) {
  console.error(`Numero de migration utilise deux fois : ${[...new Set(doublons)].join(", ")}`);
  process.exit(1);
}

const derniereMigrationLivree = versions[versions.length - 1].version;
const source = readFileSync(fichierSonde, "utf8");
const mesure = source.match(ATTENDUE);

if (!mesure) {
  // Etat attendu depuis la bascule vers mgs-vps : la sonde ne compare
  // plus aucune migration Supabase. On inventorie quand meme les
  // fichiers livres, puis on sort sans erreur.
  console.log(`${versions.length} migrations, de ${versions[0].version} a ${derniereMigrationLivree}.`);
  console.log(
    "La sonde /api/health ne lit plus Supabase (sonde mgs-vps) : aucune DERNIERE_MIGRATION_ATTENDUE a comparer.",
  );
  const trousInitiaux = trouverTrous(versions);
  const inexInitiaux = trousInitiaux.filter((trou) => !NUMEROTS_RESERVES[trou]);
  if (inexInitiaux.length > 0) {
    console.log("");
    console.log("Numerotation discontinue — a confirmer, pas a corriger automatiquement :");
    for (const trou of inexInitiaux) console.log(`  ${trou} : aucun fichier, aucune migration livree sous ce numero.`);
  }
  process.exit(0);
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
const inexpliques = trous.filter((trou) => !NUMEROTS_RESERVES[trou]);
const expliques = trous.filter((trou) => NUMEROTS_RESERVES[trou]);

if (expliques.length > 0) {
  console.log("");
  console.log("Numerotation discontinue, ecart confirme :");
  for (const trou of expliques) console.log(`  ${trou} : ${NUMEROTS_RESERVES[trou]}`);
}

if (inexpliques.length > 0) {
  console.warn("");
  console.warn("Numerotation discontinue — a confirmer, pas a corriger automatiquement :");
  for (const trou of inexpliques) console.warn(`  ${trou} : aucun fichier, aucune migration livree sous ce numero.`);
  console.warn("Si ces migrations ont ete livrees puis retirees, ignorez ce message.");
  console.warn("Une fois la raison etablie, ajoutez le numero a NUMEROTS_RESERVES plutot que d'inventer un fichier.");
}

process.exit(0);