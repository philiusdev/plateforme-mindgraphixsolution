#!/usr/bin/env node
/**
 * Audit de la dette Supabase de la console.
 *
 * Le proprietaire veut sortir totalement de Supabase : la console doit lire et
 * ecrire par `mgs-vps`, plus par un client Supabase. Ce script mesure l'ecart
 * sans rien corriger. Il repond a trois questions verifiables :
 *
 *   1. quels fichiers de `app/`, `lib/`, `components/` et `services/` importent
 *      encore `@supabase/*`, `supabase-admin`, `supabase/server` ou appellent
 *      `createServerClient()` ;
 *   2. quelles routes de `app/api/` sont encore couplees, directement ou par un
 *      helper local (`platform-admin-auth`, `site-auth`, etc.) ;
 *   3. combien d'appels `.from("table")`, `.rpc("fonction")` et
 *      `.storage.from("bucket")` ces fichiers portent ;
 *   4. si un dossier `supabase/` est revenu a la racine du depot — il a ete
 *      supprime apres la sortie totale de Supabase et ne doit pas revenir.
 *
 * Le script ne lit JAMAIS `.env.local` ni aucun fichier d'environnement : il ne
 * parcourt que les sources `.ts`, `.tsx`, `.js`, `.mjs`, `.cjs`, `.jsx`,
 * `.mts` et `.cts` sous les quatre dossiers ci-dessous. Aucun secret ne peut
 * donc apparaitre dans sa sortie.
 *
 * Usage :
 *   node scripts/audit-supabase.mjs
 *   node scripts/audit-supabase.mjs --json
 *   node scripts/audit-supabase.mjs --strict
 *   node scripts/audit-supabase.mjs --root /chemin/vers/un/depot
 *
 * Codes de sortie :
 *   0  aucune route de `app/api/` n'importe Supabase directement et aucun
 *      dossier `supabase/` n'est present a la racine
 *   1  au moins une route de `app/api/` importe Supabase directement, ou un
 *      dossier `supabase/` est present a la racine
 *   2  option ou racine invalide
 *
 * `--strict` porte le code 1 a toute route couplee, meme indirectement par un
 * helper local. C'est le mode a utiliser pour declarer la migration terminee :
 * une route qui importe encore `platform-admin-auth` (lequel importe
 * `supabase/server`) reste capable de charger un client Supabase, meme si son
 * corps ne l'utilise plus.
 */

import { readdir, readFile, stat } from "node:fs/promises";
import { dirname, extname, join, relative, resolve, sep } from "node:path";
import { fileURLToPath } from "node:url";

const DOSSIERS_SOURCES = ["app", "lib", "components", "services"];
const EXTENSIONS = new Set([".ts", ".tsx", ".js", ".jsx", ".mjs", ".cjs", ".mts", ".cts"]);
const DOSSIERS_EXCLUS = new Set([
  "node_modules",
  ".next",
  ".worktrees",
  ".git",
  "dist",
  "build",
  "coverage",
  "__tests__",
]);
const FICHIERS_EXCLUS = [
  /\.test\.[^.]+$/,
  /\.spec\.[^.]+$/,
  /\.old\.[^.]+$/,
  /\.bak$/,
  /\.orig$/,
  /\.rej$/,
];

/** Receveurs qui ne sont pas des clients Supabase (`Array.from`, `Buffer.from`...). */
const RECEVEURS_NON_SUPABASE = new Set([
  "Array",
  "Buffer",
  "Uint8Array",
  "Int8Array",
  "Uint16Array",
  "Int16Array",
  "Uint32Array",
  "Int32Array",
  "Float32Array",
  "Float64Array",
  "BigInt64Array",
  "BigUint64Array",
  "Set",
  "Map",
  "Object",
  "String",
  "Date",
  "Promise",
]);

/**
 * Ordre volontaire : une route de facturation d'agence doit compter dans
 * `facturation`, une route de sante de site dans `sante` meme si son chemin
 * contient `sites`. Les regles sont donc testees de haut en bas et la premiere
 * qui correspond gagne.
 */
const REGLES_FONCTIONNALITES = [
  ["sauvegardes", /(^|\/)(backup|sauvegarde|sauvegardes)(\/|[-_.]|$)/],
  ["cles-api", /(^|\/)(api-keys?|keys?)(\/|[-_.]|$)|key-rotation|anciennete-jetons/],
  ["graphql", /graphql/],
  ["recherche", /(^|\/)(search|recherche)(\/|[-_.]|$)/],
  ["webhooks", /webhook/],
  ["facturation", /billing|paiement|payment|facturation|factures?/],
  ["notifications", /notification|annonce|handlers\/(email|sms)|centre-notifications/],
  ["analytics", /analytics|activite-clients|mesures|tracker|reports/],
  [
    "sante",
    /(^|\/)api\/health(\/|$)|sante|site-health|site-readiness|site-availability|rapport-sante|health-severite/,
  ],
  ["monitoring", /monitoring|monitor|alerter|collector|observabilite/],
  ["agence", /agency|agence|vitrine|royal-shop|suivi-dossiers/],
  ["sites", /site-callback/],
  ["membres", /membre|member|tenant|invitation|comptes-connectes|users/],
  ["securite", /securite|security|2fa|totp|two-factor|admin-auth|platform-admin-auth|admin-session|admin-origines|rate-limit|secret-inventory|admin-journal|journal|session-idle|step-up|connexion|deconnexion|(^|\/)auth(\/|[-_.]|$)/],
  [
    "developpement",
    /development|developpement|depot-analyse|github|editeur|edition-sources|vercel-build|panneau-developpement|provider|comptes-fournisseurs/,
  ],
  ["interne", /internal|interne|jobs|cron|workflow|parallele-borne/],
  ["sites", /site|hebergement|domaine|deploy|vercel|provision|suppression|archive/],
];

const FONCTIONNALITES = [
  "sites",
  "sante",
  "monitoring",
  "analytics",
  "facturation",
  "agence",
  "membres",
  "securite",
  "webhooks",
  "cles-api",
  "recherche",
  "graphql",
  "notifications",
  "developpement",
  "sauvegardes",
  "interne",
  "autre",
];

function aider() {
  return [
    "Audit de la dette Supabase — usage :",
    "  node scripts/audit-supabase.mjs [--json] [--strict] [--root <depot>]",
    "",
    "  --json       sortie JSON seule, sans tableau",
    "  --strict     code 1 aussi quand une route est couplee indirectement",
    "  --root <d>   racine a auditer (defaut : dossier parent de scripts/)",
    "  --help       affiche cette aide",
  ].join("\n");
}

function analyserArguments(argv) {
  const options = { json: false, strict: false, root: null, aide: false };
  for (let index = 0; index < argv.length; index += 1) {
    const argument = argv[index];
    if (argument === "--json") options.json = true;
    else if (argument === "--strict") options.strict = true;
    else if (argument === "--help" || argument === "-h") options.aide = true;
    else if (argument === "--root") {
      const valeur = argv[index + 1];
      if (!valeur || valeur.startsWith("--")) return { erreur: "--root exige un chemin." };
      options.root = valeur;
      index += 1;
    } else if (argument.startsWith("--root=")) {
      options.root = argument.slice("--root=".length);
    } else {
      return { erreur: `Option inconnue : ${argument}` };
    }
  }
  return { options };
}

/**
 * Retire les commentaires en conservant les chaines et les sauts de ligne.
 *
 * Sans ce nettoyage, un commentaire du type « n'importe plus @supabase » dans
 * un fichier deja migre serait compte comme un import. Les chaines sont
 * conservees parce que les noms de tables et les chemins de modules en
 * dependent.
 */
function retirerCommentaires(source) {
  let sortie = "";
  let etat = "code";
  let index = 0;

  while (index < source.length) {
    const caractere = source[index];
    const suivant = source[index + 1];

    if (etat === "code") {
      if (caractere === "/" && suivant === "/") {
        etat = "ligne";
        index += 2;
        sortie += "  ";
        continue;
      }
      if (caractere === "/" && suivant === "*") {
        etat = "bloc";
        index += 2;
        sortie += "  ";
        continue;
      }
      if (caractere === "'") etat = "simple";
      else if (caractere === '"') etat = "double";
      else if (caractere === "`") etat = "modele";
      sortie += caractere;
      index += 1;
      continue;
    }

    if (etat === "ligne") {
      if (caractere === "\n") {
        etat = "code";
        sortie += caractere;
      } else {
        sortie += " ";
      }
      index += 1;
      continue;
    }

    if (etat === "bloc") {
      if (caractere === "*" && suivant === "/") {
        etat = "code";
        index += 2;
        sortie += "  ";
      } else {
        sortie += caractere === "\n" ? "\n" : " ";
        index += 1;
      }
      continue;
    }

    // Dans une chaine : un antislash protege le caractere suivant.
    if (caractere === "\\") {
      sortie += caractere + (suivant ?? "");
      index += 2;
      continue;
    }
    if (
      (etat === "simple" && caractere === "'") ||
      (etat === "double" && caractere === '"') ||
      (etat === "modele" && caractere === "`")
    ) {
      etat = "code";
    }
    sortie += caractere;
    index += 1;
  }

  return sortie;
}

function estModuleSupabaseLocal(source) {
  const sansExtension = source.replace(/\.(?:ts|tsx|js|jsx|mjs|cjs|mts|cts)$/, "");
  return (
    /(^|\/)supabase-admin$/.test(sansExtension) ||
    /(^|\/)supabase\/server$/.test(sansExtension) ||
    /(^|\/)supabase\/client$/.test(sansExtension) ||
    /(^|\/)supabase$/.test(sansExtension)
  );
}

function estPaquetSupabase(source) {
  return source === "@supabase/supabase-js" || source.startsWith("@supabase/");
}

/**
 * Extrait les imports statiques, les imports dynamiques et les `require`.
 * `typeSeulement` permet de distinguer une dependance de compilation d'un
 * client charge a l'execution.
 */
function extraireImports(code) {
  const imports = [];
  const vus = new Set();

  const ajouter = (source, typeSeulement) => {
    if (!source) return;
    const cle = `${typeSeulement ? "type" : "valeur"}:${source}`;
    if (vus.has(cle)) return;
    vus.add(cle);
    imports.push({ source, typeSeulement });
  };

  const statique = /(^|\n)[ \t]*(?:import|export)\s+([\s\S]*?)\s+from\s+["']([^"']+)["']/g;
  for (const correspondance of code.matchAll(statique)) {
    const clause = correspondance[2] ?? "";
    ajouter(correspondance[3], /^\s*type\s+/.test(clause));
  }

  const effetDeBord = /(^|\n)[ \t]*import\s+["']([^"']+)["']/g;
  for (const correspondance of code.matchAll(effetDeBord)) {
    ajouter(correspondance[2], false);
  }

  const dynamique = /\bimport\s*\(\s*["']([^"']+)["']\s*\)/g;
  for (const correspondance of code.matchAll(dynamique)) {
    ajouter(correspondance[1], false);
  }

  const requis = /\brequire\s*\(\s*["']([^"']+)["']\s*\)/g;
  for (const correspondance of code.matchAll(requis)) {
    ajouter(correspondance[1], false);
  }

  return imports;
}

function extraireFrom(code) {
  const tables = [];
  const stockage = [];
  const schemas = [];
  const positionsFrom = new Set();

  for (const correspondance of code.matchAll(/\bstorage\s*\.\s*from\(\s*["']([^"']+)["']/g)) {
    stockage.push(correspondance[1]);
  }

  for (const correspondance of code.matchAll(/\.schema\(\s*["']([^"']+)["']\s*\)\s*\.\s*from\(\s*["']([^"']+)["']/g)) {
    schemas.push({ schema: correspondance[1], table: correspondance[2] });
    tables.push(correspondance[2]);
    positionsFrom.add(correspondance.index + correspondance[0].lastIndexOf("from"));
  }

  const depuisReceveur = /\b([A-Za-z_$][\w$]*)\s*\.\s*from\(\s*["']([^"']+)["']/g;
  for (const correspondance of code.matchAll(depuisReceveur)) {
    const receveur = correspondance[1];
    if (RECEVEURS_NON_SUPABASE.has(receveur)) continue;
    if (receveur === "storage") continue;
    const position = correspondance.index + correspondance[0].lastIndexOf("from");
    if (positionsFrom.has(position)) continue;
    positionsFrom.add(position);
    tables.push(correspondance[2]);
  }

  // Forme `getAdminClient().from("sites")` : le receveur est un appel, pas un
  // identifiant. On ne peut pas le nommer, mais le litteral reste un nom de
  // table Supabase dans un fichier deja identifie comme couple.
  const depuisAppel = /\)\s*\.\s*from\(\s*["']([^"']+)["']/g;
  for (const correspondance of code.matchAll(depuisAppel)) {
    const position = correspondance.index + correspondance[0].lastIndexOf("from");
    if (positionsFrom.has(position)) continue;
    positionsFrom.add(position);
    tables.push(correspondance[1]);
  }

  return { tables, stockage, schemas };
}

function extraireRpc(code) {
  const rpc = [];
  for (const correspondance of code.matchAll(/\b([A-Za-z_$][\w$]*)\s*\.\s*rpc\(\s*["']([^"']+)["']/g)) {
    rpc.push(correspondance[2]);
  }
  return rpc;
}

function aUnUsageDeClient(code) {
  return /\b(?:supabase|supabaseAdmin|adminClient|sb)\s*\.\s*(?:from|rpc|schema|storage)\s*\(?/.test(code);
}

function classerFonctionnalite(cheminRelatif) {
  const chemin = cheminRelatif.split(sep).join("/").toLowerCase();
  for (const [nom, motif] of REGLES_FONCTIONNALITES) {
    if (motif.test(chemin)) return nom;
  }
  return "autre";
}

function typeDeFichier(cheminRelatif) {
  const chemin = cheminRelatif.split(sep).join("/");
  if (chemin.startsWith("app/") && /(^|\/)route\.[^.]+$/.test(chemin)) return "route";
  if (chemin.startsWith("app/")) return "page";
  if (chemin.startsWith("components/")) return "composant";
  if (chemin.startsWith("services/")) return "service";
  return "module";
}

function estRouteApi(cheminRelatif) {
  const chemin = cheminRelatif.split(sep).join("/");
  return chemin.startsWith("app/api/") && /(^|\/)route\.[^.]+$/.test(chemin);
}

async function listerFichiers(racine) {
  const fichiers = [];

  async function parcourir(dossierAbsolu) {
    let entrees;
    try {
      entrees = await readdir(dossierAbsolu, { withFileTypes: true });
    } catch {
      return;
    }
    for (const entree of entrees) {
      if (entree.isSymbolicLink()) continue;
      const absolu = join(dossierAbsolu, entree.name);
      if (entree.isDirectory()) {
        if (DOSSIERS_EXCLUS.has(entree.name)) continue;
        await parcourir(absolu);
        continue;
      }
      if (!entree.isFile()) continue;
      if (!EXTENSIONS.has(extname(entree.name))) continue;
      if (FICHIERS_EXCLUS.some((motif) => motif.test(entree.name))) continue;
      fichiers.push(absolu);
    }
  }

  for (const dossier of DOSSIERS_SOURCES) {
    await parcourir(join(racine, dossier));
  }

  return fichiers.sort();
}

function resoudreImportLocal(source, fichierAbsolu, racine) {
  let base;
  if (source.startsWith("./") || source.startsWith("../")) {
    base = resolve(dirname(fichierAbsolu), source);
  } else if (source.startsWith("@/") || source.startsWith("~/")) {
    base = resolve(racine, source.slice(2));
  } else {
    return null;
  }

  const candidats = [
    base,
    `${base}.ts`,
    `${base}.tsx`,
    `${base}.js`,
    `${base}.jsx`,
    `${base}.mjs`,
    `${base}.cjs`,
    `${base}.mts`,
    `${base}.cts`,
    join(base, "index.ts"),
    join(base, "index.tsx"),
    join(base, "index.js"),
    join(base, "index.mjs"),
  ];

  return candidats;
}

async function construireGraphe(fichiers, racine) {
  const parChemin = new Map();
  const donnees = new Map();

  for (const absolu of fichiers) {
    const relatif = relative(racine, absolu).split(sep).join("/");
    const source = await readFile(absolu, "utf8");
    const code = retirerCommentaires(source);
    const imports = extraireImports(code);
    const from = extraireFrom(code);
    const rpc = extraireRpc(code);

    const importsSupabase = imports
      .filter((entree) => estPaquetSupabase(entree.source) || estModuleSupabaseLocal(entree.source))
      .map((entree) => ({
        source: entree.source,
        typeSeulement: entree.typeSeulement,
        motif: estPaquetSupabase(entree.source) ? "paquet" : "module-local",
      }));

    const appelsCreateServerClient = (
      code.match(/\bcreateServerClient\s*\(/g) ?? []
    ).length;

    const usageSansImport = importsSupabase.length === 0 && aUnUsageDeClient(code);
    const direct = importsSupabase.length > 0 || appelsCreateServerClient > 0 || usageSansImport;
    const typeSeulement =
      direct &&
      importsSupabase.length > 0 &&
      importsSupabase.every((entree) => entree.typeSeulement) &&
      appelsCreateServerClient === 0 &&
      !usageSansImport;

    const entree = {
      chemin: relatif,
      absolu,
      fonctionnalite: classerFonctionnalite(relatif),
      type: typeDeFichier(relatif),
      estRouteApi: estRouteApi(relatif),
      direct,
      typeSeulement,
      importsSupabase,
      appelsCreateServerClient,
      usageSansImport,
      from: from.tables,
      stockage: from.stockage,
      schemas: from.schemas,
      rpc,
      imports,
    };

    donnees.set(relatif, entree);
    parChemin.set(absolu, entree);
  }

  // Resolution des imports locaux, uniquement pour les fichiers analyses.
  for (const entree of donnees.values()) {
    entree.importsLocaux = [];
    for (const imp of entree.imports) {
      if (imp.typeSeulement) continue;
      const candidats = resoudreImportLocal(imp.source, entree.absolu, racine);
      if (!candidats) continue;
      for (const candidat of candidats) {
        const cible = parChemin.get(candidat);
        if (cible) {
          entree.importsLocaux.push({ source: imp.source, cible: cible.chemin });
          break;
        }
      }
    }
  }

  return donnees;
}

/**
 * Chaine d'imports locale qui mene d'une route a un fichier couple.
 * `null` quand la route n'est couplee que directement (ou pas du tout).
 */
function chaineIndirecte(entree, donnees, memo = new Map(), pile = new Set()) {
  if (entree.direct) return null;
  if (memo.has(entree.chemin)) return memo.get(entree.chemin);
  if (pile.has(entree.chemin)) return null;
  pile.add(entree.chemin);

  for (const lien of entree.importsLocaux ?? []) {
    const cible = donnees.get(lien.cible);
    if (!cible) continue;
    if (cible.direct) {
      const chaine = [cible.chemin];
      pile.delete(entree.chemin);
      memo.set(entree.chemin, chaine);
      return chaine;
    }
    const suite = chaineIndirecte(cible, donnees, memo, pile);
    if (suite) {
      const chaine = [cible.chemin, ...suite];
      pile.delete(entree.chemin);
      memo.set(entree.chemin, chaine);
      return chaine;
    }
  }

  pile.delete(entree.chemin);
  memo.set(entree.chemin, null);
  return null;
}

function construireRapport(donnees, options) {
  const fichiers = [...donnees.values()].sort((a, b) => a.chemin.localeCompare(b.chemin));
  const couples = fichiers.filter((entree) => entree.direct);
  const memo = new Map();

  const routesCouplees = [];
  for (const entree of fichiers) {
    if (!entree.estRouteApi) continue;
    if (entree.direct) {
      routesCouplees.push({
        chemin: entree.chemin,
        fonctionnalite: entree.fonctionnalite,
        direct: true,
        chaine: [],
      });
      continue;
    }
    const chaine = chaineIndirecte(entree, donnees, memo);
    if (chaine) {
      routesCouplees.push({
        chemin: entree.chemin,
        fonctionnalite: entree.fonctionnalite,
        direct: false,
        chaine,
      });
    }
  }

  const routesAnalysees = fichiers.filter((entree) => entree.estRouteApi).length;
  const routesDirectes = routesCouplees.filter((route) => route.direct);
  const routesIndirectes = routesCouplees.filter((route) => !route.direct);

  const fonctionnalites = FONCTIONNALITES.map((nom) => {
    const dedans = couples.filter((entree) => entree.fonctionnalite === nom);
    const routes = routesCouplees.filter((route) => route.fonctionnalite === nom);
    return {
      nom,
      fichiers: dedans.map((entree) => entree.chemin),
      fichiersCouples: dedans.length,
      routesCouplees: routes.map((route) => route.chemin),
      routesDirectes: routes.filter((route) => route.direct).map((route) => route.chemin),
      routesIndirectes: routes.filter((route) => !route.direct).map((route) => route.chemin),
      appelsFrom: dedans.reduce((total, entree) => total + entree.from.length, 0),
      appelsRpc: dedans.reduce((total, entree) => total + entree.rpc.length, 0),
      appelsStockage: dedans.reduce((total, entree) => total + entree.stockage.length, 0),
      etat:
        dedans.length === 0
          ? "propre"
          : routes.some((route) => route.direct)
            ? "routes-a-porter"
            : routes.length > 0
              ? "routes-couplees-indirectement"
              : "fichiers-a-porter",
    };
  });

  const codeSortie =
    routesDirectes.length > 0 ||
    (options.strict && routesCouplees.length > 0) ||
    options.dossierSupabasePresent
      ? 1
      : 0;

  return {
    version: 1,
    genereLe: new Date().toISOString(),
    racine: options.racine,
    modeStrict: Boolean(options.strict),
    resume: {
      fichiersAnalyses: fichiers.length,
      fichiersCouples: couples.length,
      importsSupabase: couples.reduce((total, entree) => total + entree.importsSupabase.length, 0),
      appelsFrom: couples.reduce((total, entree) => total + entree.from.length, 0),
      appelsRpc: couples.reduce((total, entree) => total + entree.rpc.length, 0),
      appelsStockage: couples.reduce((total, entree) => total + entree.stockage.length, 0),
      routesAnalysees,
      routesDirectes: routesDirectes.length,
      routesCoupleesIndirectement: routesIndirectes.length,
      routesCouplees: routesCouplees.length,
      dossierSupabasePresent: Boolean(options.dossierSupabasePresent),
      codeSortie,
    },
    fonctionnalites,
    fichiersCouples: couples.map((entree) => ({
      chemin: entree.chemin,
      fonctionnalite: entree.fonctionnalite,
      type: entree.type,
      estRouteApi: entree.estRouteApi,
      typeSeulement: entree.typeSeulement,
      importsSupabase: entree.importsSupabase,
      createServerClient: entree.appelsCreateServerClient,
      usageSansImport: entree.usageSansImport,
      from: entree.from,
      rpc: entree.rpc,
      stockage: entree.stockage,
      schemas: entree.schemas,
    })),
    routesCouplees,
  };
}

function tableauLisible(rapport) {
  const lignes = [];
  const entete = [
    "Fonctionnalite",
    "Fichiers",
    "Routes",
    "Dir.",
    "Indir.",
    ".from",
    ".rpc",
    "Etat",
  ];
  const largeurs = entete.map((titre, index) => {
    const valeurs = rapport.fonctionnalites.map((entree) => {
      if (index === 0) return entree.nom;
      if (index === 1) return String(entree.fichiersCouples);
      if (index === 2) return String(entree.routesCouplees.length);
      if (index === 3) return String(entree.routesDirectes.length);
      if (index === 4) return String(entree.routesIndirectes.length);
      if (index === 5) return String(entree.appelsFrom);
      if (index === 6) return String(entree.appelsRpc);
      return entree.etat;
    });
    return Math.max(titre.length, ...valeurs.map((valeur) => valeur.length));
  });
  const formater = (valeurs) =>
    valeurs.map((valeur, index) => valeur.padEnd(largeurs[index])).join("  ");

  lignes.push(formater(entete));
  lignes.push(formater(largeurs.map((largeur) => "-".repeat(largeur))));
  for (const entree of rapport.fonctionnalites) {
    lignes.push(
      formater([
        entree.nom,
        String(entree.fichiersCouples),
        String(entree.routesCouplees.length),
        String(entree.routesDirectes.length),
        String(entree.routesIndirectes.length),
        String(entree.appelsFrom),
        String(entree.appelsRpc),
        entree.etat,
      ]),
    );
  }
  return lignes.join("\n");
}

function sortieLisible(rapport) {
  const lignes = [];
  lignes.push("Audit Supabase de la console MGS");
  lignes.push(`Racine : ${rapport.racine}`);
  lignes.push(`Date   : ${rapport.genereLe}`);
  lignes.push("");
  lignes.push(
    `${rapport.resume.fichiersAnalyses} fichiers analyses, ` +
      `${rapport.resume.fichiersCouples} couples a Supabase, ` +
      `${rapport.resume.routesDirectes}/${rapport.resume.routesAnalysees} routes API couplees directement, ` +
      `${rapport.resume.routesCoupleesIndirectement} indirectement.`,
  );
  lignes.push(`Dossier supabase/ a la racine : ${rapport.resume.dossierSupabasePresent ? "PRESENT (retour interdit)" : "absent"}.`);
  lignes.push(
    `${rapport.resume.appelsFrom} appels .from(), ` +
      `${rapport.resume.appelsRpc} appels .rpc(), ` +
      `${rapport.resume.appelsStockage} appels .storage.from().`,
  );
  lignes.push("");
  lignes.push(tableauLisible(rapport));

  for (const entree of rapport.fonctionnalites) {
    const details = rapport.fichiersCouples.filter(
      (fichier) => fichier.fonctionnalite === entree.nom,
    );
    if (details.length === 0) continue;
    lignes.push("");
    lignes.push(`[${entree.nom}] ${details.length} fichier(s)`);
    for (const fichier of details) {
      const marques = [];
      if (fichier.estRouteApi) marques.push("route API");
      if (fichier.typeSeulement) marques.push("type seulement");
      if (fichier.usageSansImport) marques.push("usage sans import");
      if (fichier.createServerClient > 0) marques.push("createServerClient");
      if (fichier.from.length > 0) marques.push(`${fichier.from.length} .from()`);
      if (fichier.rpc.length > 0) marques.push(`${fichier.rpc.length} .rpc()`);
      if (fichier.stockage.length > 0) marques.push(`${fichier.stockage.length} .storage`);
      lignes.push(`  ${fichier.chemin}${marques.length ? ` (${marques.join(", ")})` : ""}`);
    }
  }

  const indirectes = rapport.routesCouplees.filter((route) => !route.direct);
  if (indirectes.length > 0) {
    lignes.push("");
    lignes.push(`Routes couplees par un helper local (${indirectes.length}) :`);
    for (const route of indirectes) {
      lignes.push(`  ${route.chemin}`);
      lignes.push(`    -> ${route.chaine.join(" -> ")}`);
    }
  }

  lignes.push("");
  lignes.push(
    rapport.resume.codeSortie === 0
      ? "Code de sortie 0 : aucune route API n'importe Supabase directement, dossier supabase/ absent."
      : rapport.resume.routesDirectes > 0
        ? "Code de sortie 1 : des routes API importent encore Supabase."
        : rapport.resume.dossierSupabasePresent
          ? "Code de sortie 1 : le dossier supabase/ est revenu a la racine."
          : "Code de sortie 1 (--strict) : des routes API restent couplees par un helper local.",
  );

  return lignes.join("\n");
}

async function principal() {
  const { options, erreur } = analyserArguments(process.argv.slice(2));
  if (erreur) {
    console.error(`audit-supabase : ${erreur}`);
    console.error(aider());
    process.exitCode = 2;
    return;
  }
  if (options.aide) {
    console.log(aider());
    return;
  }

  const racineParDefaut = dirname(dirname(fileURLToPath(import.meta.url)));
  const racine = resolve(options.root ?? racineParDefaut);

  try {
    const information = await stat(racine);
    if (!information.isDirectory()) throw new Error("ce n'est pas un dossier");
  } catch {
    console.error(`audit-supabase : racine introuvable ou invalide : ${racine}`);
    process.exitCode = 2;
    return;
  }

  const fichiers = await listerFichiers(racine);
  if (fichiers.length === 0) {
    console.error(`audit-supabase : aucune source .ts/.tsx/.js/.mjs trouvee sous ${racine}`);
    process.exitCode = 2;
    return;
  }

  let dossierSupabasePresent = false;
  try {
    dossierSupabasePresent = (await stat(join(racine, "supabase"))).isDirectory();
  } catch {
    dossierSupabasePresent = false;
  }

  const donnees = await construireGraphe(fichiers, racine);
  const rapport = construireRapport(donnees, { ...options, racine, dossierSupabasePresent });

  if (options.json) console.log(JSON.stringify(rapport, null, 2));
  else console.log(sortieLisible(rapport));

  process.exitCode = rapport.resume.codeSortie;
}

// Exporte pour les tests ; le script ne s'execute que lance directement.
export {
  retirerCommentaires,
  extraireImports,
  extraireFrom,
  extraireRpc,
  classerFonctionnalite,
  estRouteApi,
  construireGraphe,
  construireRapport,
  analyserArguments,
};

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  await principal();
}
