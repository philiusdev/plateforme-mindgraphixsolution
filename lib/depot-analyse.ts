/**
 * Analyse « au peigne fin » d'un dépôt GitHub pour le parcours
 * « Nouveau client depuis un dépôt » de la console.
 *
 * Fonctions pures : aucune lecture réseau, aucun accès fichier, aucun état
 * global. Chaque cas impossible ou illisible est rendu tel quel (ok: false,
 * detail explicite) ; jamais de valeur inventée.
 */

export type CheckPeigne = {
  libelle: string;
  ok: boolean;
  detail: string | null;
};

/** Nombre maximal de fichiers candidats à l'analyse des comptes SEED/ADMIN. */
export const MAX_FICHIERS_CANDIDATS = 4;

/** Nombre maximal d'emails rendus, par contenu puis cumulés côté appelant. */
export const MAX_EMAILS = 10;

/** Fenêtre de fraîcheur du dépôt : un push plus vieux que ce seuil échoue. */
export const SEUIL_PUSH_JOURS = 400;

const SEGMENTS_INTERDITS = new Set(["node_modules", "dist", ".next", "vendor", "lock"]);
/** Fichiers de verrouillage : `yarn.lock`, `package-lock.json`, `composer.lock`… */
const REGEX_FICHIER_VERROUILLAGE = /(^|[-_.])lock([-_.]|$)/;
const EXTENSIONS_SEED = new Set(["sql", "ts", "js", "mjs", "cjs", "json", "yml", "yaml"]);

function cheminNormalise(chemin: string): string {
  return chemin.replace(/\\/g, "/").replace(/\/{2,}/g, "/").replace(/^\.?\//, "").trim();
}

function baseNom(chemin: string): string {
  const segments = chemin.split("/");
  return (segments[segments.length - 1] ?? "").toLowerCase();
}

/**
 * Vrai quand le chemin est exclu de l'analyse : dépendances et artefacts
 * (node_modules, dist/, .next/, vendor/), fichiers de verrouillage, et tout
 * vrai fichier d'environnement. Seuls les fichiers `.env*.example` sont
 * admis (indices de variables) ; jamais un `.env` réel.
 */
function cheminExclu(chemin: string): boolean {
  const segments = chemin.toLowerCase().split("/").filter(Boolean);
  if (segments.some((segment) => SEGMENTS_INTERDITS.has(segment))) return true;
  const base = baseNom(chemin);
  if (REGEX_FICHIER_VERROUILLAGE.test(base)) return true;
  if (base === ".env") return true;
  if (base.startsWith(".env") && !base.endsWith(".example")) return true;
  return false;
}

/**
 * Niveau de pertinence d'un fichier candidat :
 *   0 — `supabase/migrations/*seed*` (semences officielles du schéma) ;
 *   1 — `**​/seed*.sql|ts|js|json|yml` et `prisma/seed*` ;
 *   2 — chemin contenant `admin` ET (`seed` | `migrations` | `supabase`) ;
 *   3 — `.env.example` et `.env.local.example` (indices de variables) ;
 *   null — pas un candidat.
 */
function prioriteCandidat(chemin: string): number | null {
  const miniscule = chemin.toLowerCase();
  const base = baseNom(chemin);
  if (miniscule.startsWith("supabase/migrations/") && base.includes("seed")) return 0;
  const dernierPoint = base.lastIndexOf(".");
  const extension = dernierPoint > 0 ? base.slice(dernierPoint + 1) : "";
  if (EXTENSIONS_SEED.has(extension) && /^seed[\w.-]*$/.test(base.slice(0, dernierPoint))) return 1;
  if (miniscule.startsWith("prisma/") && base.startsWith("seed")) return 1;
  if (
    miniscule.includes("admin")
    && (miniscule.includes("seed") || miniscule.includes("migrations") || miniscule.includes("supabase"))
  ) {
    return 2;
  }
  if (base === ".env.example" || base === ".env.local.example") return 3;
  return null;
}

/**
 * Choisit au plus `MAX_FICHIERS_CANDIDATS` fichiers susceptibles d'abriter
 * des comptes SEED/ADMIN, classés par pertinence puis par chemin (tri stable
 * et déterministe, indépendant de l'ordre d'entrée de l'arbre).
 */
export function choisirFichiersCandidats(chemins: string[]): string[] {
  const vus = new Set<string>();
  const candidats: Array<{ priorite: number; chemin: string }> = [];
  for (const brut of chemins) {
    if (typeof brut !== "string") continue;
    const chemin = cheminNormalise(brut);
    if (!chemin || cheminExclu(chemin)) continue;
    if (vus.has(chemin)) continue;
    const priorite = prioriteCandidat(chemin);
    if (priorite === null) continue;
    vus.add(chemin);
    candidats.push({ priorite, chemin });
  }
  candidats.sort((a, b) =>
    a.priorite - b.priorite || (a.chemin < b.chemin ? -1 : a.chemin > b.chemin ? 1 : 0));
  return candidats.slice(0, MAX_FICHIERS_CANDIDATS).map((candidat) => candidat.chemin);
}

const REGEX_EMAIL = /[A-Za-z0-9._%+-]+@[A-Za-z0-9.-]+\.[A-Za-z]{2,}/g;

/** Domaines de remplacement : réservés à la documentation ou aux tests. */
const DOMAINES_REMPLACEMENT = [
  /(^|\.)example\.(com|org|net)$/,
  /(^|\.)test\.(com|org|net)$/,
  /(^|\.)domain\.com$/,
  /(^|\.)localhost$/,
];

/** Préfixes de domaine manifestement placeholder (« your-domain… »). */
const PREFIXES_REMPLACEMENT = /^(your[-_]?domain|yourdomain|votre[-_]?domaine|votredomaine|ton[-_]?domaine|mon[-_]?domaine|change[-_]?me|placeholder)([-_.]|$)/;

/** Marqueurs placeholder n'importe où dans la partie locale ou le domaine. */
const MARQUEURS_REMPLACEMENT = /xxx|placeholder|changeme|change[-_]?me|votre[-_]?domaine|exemple|__+/i;

function emailPlaceholder(email: string): boolean {
  const arobase = email.lastIndexOf("@");
  if (arobase <= 0) return true;
  const local = email.slice(0, arobase).toLowerCase();
  const domaine = email.slice(arobase + 1).toLowerCase();
  if (!local || !domaine) return true;
  if (DOMAINES_REMPLACEMENT.some((motif) => motif.test(domaine))) return true;
  if (PREFIXES_REMPLACEMENT.test(domaine)) return true;
  if (MARQUEURS_REMPLACEMENT.test(local) || MARQUEURS_REMPLACEMENT.test(domaine)) return true;
  return false;
}

/**
 * Extrait les emails d'un contenu (semences, .env.example…) : uniques, en
 * minuscules, dans l'ordre d'apparition, sans les adresses placeholder.
 */
export function extraireEmails(contenu: string, max = MAX_EMAILS): string[] {
  if (typeof contenu !== "string" || contenu.length === 0) return [];
  const limite = Number.isFinite(max) && max > 0 ? Math.floor(max) : MAX_EMAILS;
  const emails: string[] = [];
  const vus = new Set<string>();
  for (const correspondance of contenu.matchAll(REGEX_EMAIL)) {
    const email = correspondance[0].toLowerCase();
    if (emailPlaceholder(email)) continue;
    if (vus.has(email)) continue;
    vus.add(email);
    emails.push(email);
    if (emails.length >= limite) break;
  }
  return emails;
}

export type ProjetVercelPeigne = {
  id: string;
  name: string;
  link?: unknown;
};

/**
 * Retrouve le projet Vercel lié à un dépôt GitHub « owner/repo » :
 * `link.type === 'github'` et `link.repo` identique au nom complet **ou au
 * basename seul** (le préfixe d'organisation n'est pas renseigné par Vercel ;
 * p. ex. il renvoie `portfolio` quand le dépôt est `philiusdev/portfolio`).
 * Comparaison insensible à la casse. `link.repoId` est volontairement
 * ignoré : seule la liaison par nom est acceptée. Rend `null` sinon.
 */
export function trouverProjetVercelPeigne(
  projets: Array<ProjetVercelPeigne>,
  fullName: string,
): ProjetVercelPeigne | null {
  const cible = fullName.trim().toLowerCase();
  if (!cible || !Array.isArray(projets)) return null;
  // Vercel expose `link.repo` SANS le préfixe d'organisation — p. ex.
  // "portfolio" alors que le dépôt est "philiusdev/portfolio". On accepte les
  // deux formes (full_name complet ou basename seul, casse insensible).
  const basename = cible.split("/").pop()?.toLowerCase() ?? "";
  for (const projet of projets) {
    if (!projet || typeof projet !== "object") continue;
    const lien = projet.link;
    if (!lien || typeof lien !== "object") continue;
    const { type, repo } = lien as { type?: unknown; repo?: unknown };
    if (type !== "github") continue;
    const repoLower = String(repo ?? "").trim().toLowerCase();
    if (repoLower === cible || (basename && repoLower === basename)) return projet;
  }
  return null;
}

export type ArbreFichiers = "complet" | "tronque" | "indisponible";

export type EntreesPeigne = {
  /** Branche par défaut renvoyée par GitHub, `null` si inconnue. */
  defaultBranch: string | null;
  /** false = actif, true = archivé, null = inconnu. */
  archived: boolean | null;
  /** Date ISO du dernier push, `null` si inconnue ou illisible. */
  pushedAt: string | null;
  /** Chemins de fichiers de l'arbre GitHub (vides si l'arbre est indisponible). */
  chemins: string[];
  /** URLs relevées (fichiers candidats, dépôt, projet Vercel) à valider. */
  urls: string[];
  /** État de l'arbre de fichiers récupéré. */
  arbre: ArbreFichiers;
  /** Instant de référence, injectable pour des tests déterministes. */
  maintenant?: Date;
};

const REGEX_README = /^readme(\.[a-z0-9]+)?$/;

function verifierUrlsHttps(urls: string[]): CheckPeigne {
  const invalides: string[] = [];
  for (const url of urls) {
    if (typeof url !== "string" || url.trim().length === 0) continue;
    try {
      const analysee = new URL(url);
      if (analysee.protocol !== "https:") invalides.push(url.slice(0, 120));
    } catch {
      invalides.push(url.slice(0, 120));
    }
  }
  if (invalides.length > 0) {
    return {
      libelle: "URLs en HTTPS",
      ok: false,
      detail: `URLs non HTTPS ou illisibles : ${invalides.slice(0, 5).join(", ")}.`,
    };
  }
  return {
    libelle: "URLs en HTTPS",
    ok: true,
    detail: urls.length > 0 ? null : "Aucune URL détectée ; rien à valider.",
  };
}

/**
 * Calcule les checks finaux d'un dépôt. Chaque fait illisible produit un
 * check `ok: false` avec un detail explicite : rien n'est supposé acquis.
 */
export function construirePeigne(entrees: EntreesPeigne): CheckPeigne[] {
  const maintenant = entrees.maintenant ?? new Date();
  const checks: CheckPeigne[] = [];

  const branche = typeof entrees.defaultBranch === "string" ? entrees.defaultBranch.trim() : "";
  checks.push({
    libelle: "Branche par défaut présente",
    ok: branche.length > 0,
    detail: branche.length > 0 ? null : "Aucune branche par défaut renvoyée par GitHub.",
  });

  checks.push({
    libelle: "Dépôt non archivé",
    ok: entrees.archived === false,
    detail: entrees.archived === false
      ? null
      : entrees.archived === true
        ? "Le dépôt est archivé : il ne peut plus recevoir de push."
        : "GitHub n’a pas renseigné le statut d’archivage du dépôt.",
  });

  const instantPush = typeof entrees.pushedAt === "string" ? Date.parse(entrees.pushedAt) : Number.NaN;
  if (Number.isFinite(instantPush)) {
    const jours = Math.max(0, Math.floor((maintenant.getTime() - instantPush) / 86_400_000));
    checks.push({
      libelle: "Dépôt publié récemment",
      ok: jours < SEUIL_PUSH_JOURS,
      detail: jours < SEUIL_PUSH_JOURS
        ? null
        : `Dernier push il y a ${jours} jours (seuil : ${SEUIL_PUSH_JOURS} jours).`,
    });
  } else {
    checks.push({
      libelle: "Dépôt publié récemment",
      ok: false,
      detail: "Aucune date de push exploitable renvoyée par GitHub.",
    });
  }

  checks.push({
    libelle: "Arbre de fichiers complet",
    ok: entrees.arbre === "complet",
    detail: entrees.arbre === "complet"
      ? null
      : entrees.arbre === "tronque"
        ? "L’arbre GitHub est tronqué (100 000 entrées max) : l’analyse des fichiers est partielle."
        : "L’arbre de fichiers est indisponible : présence des fichiers non vérifiable.",
  });

  const chemins = entrees.chemins
    .filter((chemin): chemin is string => typeof chemin === "string")
    .map((chemin) => chemin.toLowerCase());
  const arbreExploite = entrees.arbre !== "indisponible";

  const readme = chemins.find((chemin) => REGEX_README.test(baseNom(chemin))) ?? null;
  checks.push({
    libelle: "README présent",
    ok: readme !== null,
    detail: readme !== null
      ? null
      : arbreExploite
        ? "Aucun README trouvé dans l’arbre du dépôt."
        : "Arbre indisponible : présence du README non vérifiable.",
  });

  const packageJson = chemins.find((chemin) => baseNom(chemin) === "package.json") ?? null;
  checks.push({
    libelle: "package.json présent",
    ok: packageJson !== null,
    detail: packageJson !== null
      ? null
      : arbreExploite
        ? "Aucun package.json trouvé dans l’arbre du dépôt."
        : "Arbre indisponible : présence du package.json non vérifiable.",
  });

  checks.push(verifierUrlsHttps(entrees.urls));

  return checks;
}
