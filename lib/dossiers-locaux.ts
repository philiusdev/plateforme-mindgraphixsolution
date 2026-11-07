import { execFile } from "node:child_process";
import { createHash, randomBytes } from "node:crypto";
import { chmod, lstat, open, readdir, readFile, realpath, rename, stat, unlink } from "node:fs/promises";
import { join, sep } from "node:path";
import { promisify } from "node:util";

import { cheminSensible, cheminValide } from "./github-source-safety.ts";

/**
 * Edition locale des projets : le Centre lit et ecrit directement dans les
 * dossiers deja presents sur la machine qui l'execute, sans cloner GitHub.
 *
 * ---------------------------------------------------------------------------
 * LE PROBLEME RESOLU
 * ---------------------------------------------------------------------------
 * L'editeur des sites passe par l'API GitHub : chaque modification devient un
 * commit distant. Sur le poste de developpement, les projets existent deja
 * (`~/Projects/<projet>`, avec leurs branches, leurs `.env.local` et leurs
 * modifications en cours). Les recloner ailleurs creerait une seconde copie qui
 * diverge. Ce module travaille donc dans ces dossiers, et seulement la.
 *
 * ---------------------------------------------------------------------------
 * PERIMETRE ET GARDE-FOUS
 * ---------------------------------------------------------------------------
 *   1. Desactive par defaut. Il faut `MGS_DOSSIERS_LOCAUX_RACINE` (chemin
 *      absolu), et jamais sur Vercel (`VERCEL` defini) : un serveur heberge n'a
 *      pas de dossiers de travail a exposer.
 *   2. Un projet est un sous-dossier direct de la racine qui contient `.git`
 *      (depot ou worktree). Rien au-dessus de la racine n'est atteignable : le
 *      chemin reel (liens symboliques resolus) doit rester dans le projet.
 *   3. Les memes chemins sensibles que l'editeur GitHub sont refuses
 *      (`.env*`, cles, credentials), ainsi que `.git`, `node_modules`, `.next`
 *      et `.vercel`. Le Centre n'execute aucune commande du projet ; il lit
 *      seulement l'etat Git (branche, origine, fichiers modifies).
 *   4. Chaque ecriture porte l'empreinte du fichier lu. Si le fichier a change
 *      sur le disque entre-temps (autre administrateur, editeur local), elle
 *      est refusee : personne n'ecrase le travail d'un autre en silence.
 *   5. Rien n'est commite ni pousse : publier reste une action Git explicite
 *      du developpeur.
 */

export const TAILLE_FICHIER_LOCAL_MAX = 512 * 1024;
const ENTREES_MAX = 500;
const DOSSIERS_IGNORES = new Set([".git", "node_modules", ".next", ".vercel", ".turbo", ".expo"]);
const NOM_PROJET = /^[A-Za-z0-9][A-Za-z0-9._-]{0,99}$/;
const executer = promisify(execFile);

export class ErreurDossierLocal extends Error {
  readonly status: number;

  constructor(message: string, status: number) {
    super(message);
    this.name = "ErreurDossierLocal";
    this.status = status;
  }
}

/** La racine configuree, ou `null` quand le mode local est desactive. */
export function racineDossiersLocaux(): string | null {
  if (process.env.VERCEL) return null;
  const racine = process.env.MGS_DOSSIERS_LOCAUX_RACINE?.trim();
  return racine && racine.startsWith("/") ? racine : null;
}

export type ProjetLocal = {
  id: string;
  chemin: string;
  branche: string | null;
  depot_github: string | null;
  fichiers_modifies: number | null;
};

async function git(dossier: string, args: string[]): Promise<string | null> {
  try {
    const { stdout } = await executer("git", ["-C", dossier, ...args], {
      timeout: 5_000,
      maxBuffer: 1024 * 1024,
      env: { ...process.env, GIT_TERMINAL_PROMPT: "0", GIT_OPTIONAL_LOCKS: "0" },
    });
    return stdout;
  } catch {
    return null;
  }
}

/** `https://github.com/o/r.git`, `git@github.com:o/r.git` -> `o/r`. */
export function depotDepuisOrigine(origine: string | null): string | null {
  const correspondance = origine?.trim().match(/github\.com[:/]([A-Za-z0-9_.-]+)\/([A-Za-z0-9_.-]+?)(?:\.git)?\/?$/);
  return correspondance ? `${correspondance[1]}/${correspondance[2]}` : null;
}

async function dossierProjet(racine: string, id: string): Promise<string> {
  if (!NOM_PROJET.test(id)) throw new ErreurDossierLocal("Projet local invalide.", 400);
  const racineReelle = await realpath(racine);
  const dossier = await realpath(join(racineReelle, id)).catch(() => null);
  if (!dossier || dossier !== join(racineReelle, id)) {
    throw new ErreurDossierLocal("Projet local introuvable.", 404);
  }
  const marqueur = await lstat(join(dossier, ".git")).catch(() => null);
  if (!marqueur) throw new ErreurDossierLocal("Ce dossier n’est pas un projet Git.", 404);
  return dossier;
}

export async function listerProjetsLocaux(racine: string): Promise<ProjetLocal[]> {
  const entrees = await readdir(racine, { withFileTypes: true }).catch(() => {
    throw new ErreurDossierLocal("La racine des dossiers locaux est illisible.", 503);
  });
  const projets = await Promise.all(entrees
    .filter((entree) => entree.isDirectory() && NOM_PROJET.test(entree.name))
    .map(async (entree): Promise<ProjetLocal | null> => {
      const dossier = join(racine, entree.name);
      if (!(await lstat(join(dossier, ".git")).catch(() => null))) return null;
      const [branche, origine, statut] = await Promise.all([
        git(dossier, ["rev-parse", "--abbrev-ref", "HEAD"]),
        git(dossier, ["remote", "get-url", "origin"]),
        git(dossier, ["status", "--porcelain=v1"]),
      ]);
      return {
        id: entree.name,
        chemin: dossier,
        branche: branche?.trim() || null,
        depot_github: depotDepuisOrigine(origine),
        fichiers_modifies: statut === null ? null : statut.split("\n").filter(Boolean).length,
      };
    }));
  return projets
    .filter((projet): projet is ProjetLocal => projet !== null)
    .sort((a, b) => a.id.localeCompare(b.id, "fr"));
}

function cheminAutorise(chemin: string): boolean {
  if (chemin === "") return true;
  return cheminValide(chemin) &&
    !cheminSensible(chemin) &&
    !chemin.split("/").some((segment) => DOSSIERS_IGNORES.has(segment));
}

/** Chemin reel dans le projet, liens symboliques resolus ; leve sinon. */
async function resoudre(racine: string, id: string, chemin: string, doitExister = true): Promise<string> {
  if (!cheminAutorise(chemin)) throw new ErreurDossierLocal("Ce chemin n’est pas modifiable depuis le Centre.", 403);
  const dossier = await dossierProjet(racine, id);
  const cible = chemin ? join(dossier, ...chemin.split("/")) : dossier;
  const reel = await realpath(cible).catch(() => null);
  if (reel) {
    if (reel !== dossier && !reel.startsWith(dossier + sep)) {
      throw new ErreurDossierLocal("Ce chemin sort du projet.", 403);
    }
    return reel;
  }
  if (doitExister) throw new ErreurDossierLocal("Fichier ou dossier introuvable.", 404);
  // Nouveau fichier : son dossier parent doit exister et rester dans le projet.
  const segments = chemin.split("/");
  const parent = await realpath(join(dossier, ...segments.slice(0, -1))).catch(() => null);
  if (!parent || (parent !== dossier && !parent.startsWith(dossier + sep))) {
    throw new ErreurDossierLocal("Le dossier parent est introuvable.", 404);
  }
  return join(parent, segments[segments.length - 1]);
}

export type EntreeLocale = { nom: string; chemin: string; type: "dossier" | "fichier"; taille: number | null };

export async function listerDossierLocal(racine: string, id: string, chemin: string): Promise<EntreeLocale[]> {
  const dossier = await resoudre(racine, id, chemin);
  const entrees = await readdir(dossier, { withFileTypes: true }).catch(() => {
    throw new ErreurDossierLocal("Ce dossier est illisible.", 404);
  });
  const visibles = entrees
    .filter((entree) => entree.isDirectory() || entree.isFile())
    .map((entree) => ({
      nom: entree.name,
      chemin: chemin ? `${chemin}/${entree.name}` : entree.name,
      type: entree.isDirectory() ? "dossier" as const : "fichier" as const,
    }))
    .filter((entree) => cheminAutorise(entree.chemin))
    .sort((a, b) => a.type === b.type ? a.nom.localeCompare(b.nom, "fr") : a.type === "dossier" ? -1 : 1)
    .slice(0, ENTREES_MAX);
  return Promise.all(visibles.map(async (entree) => ({
    ...entree,
    taille: entree.type === "fichier"
      ? (await stat(join(dossier, entree.nom)).catch(() => null))?.size ?? null
      : null,
  })));
}

export function empreinte(contenu: Buffer | string): string {
  return createHash("sha256").update(contenu).digest("hex");
}

export async function lireFichierLocal(racine: string, id: string, chemin: string) {
  if (!chemin) throw new ErreurDossierLocal("Indiquez un fichier.", 400);
  const fichier = await resoudre(racine, id, chemin);
  const infos = await stat(fichier);
  if (!infos.isFile()) throw new ErreurDossierLocal("Ce chemin n’est pas un fichier.", 400);
  if (infos.size > TAILLE_FICHIER_LOCAL_MAX) throw new ErreurDossierLocal("Fichier trop volumineux pour l’éditeur (512 Kio maximum).", 413);
  const octets = await readFile(fichier);
  let contenu: string;
  try {
    contenu = new TextDecoder("utf-8", { fatal: true }).decode(octets);
  } catch {
    throw new ErreurDossierLocal("Fichier binaire : il ne s’ouvre pas dans l’éditeur.", 415);
  }
  return { chemin, contenu, version: empreinte(octets), taille: infos.size };
}

/**
 * Ecrit un fichier si sa version disque est toujours celle qui a ete lue.
 * `version` nulle : creation, refusee si le fichier existe deja.
 */
export async function ecrireFichierLocal(
  racine: string,
  id: string,
  chemin: string,
  contenu: string,
  version: string | null,
) {
  if (!chemin) throw new ErreurDossierLocal("Indiquez un fichier.", 400);
  const octets = Buffer.from(contenu, "utf8");
  if (octets.length > TAILLE_FICHIER_LOCAL_MAX) throw new ErreurDossierLocal("Contenu trop volumineux (512 Kio maximum).", 413);
  const fichier = await resoudre(racine, id, chemin, false);
  const actuel = await stat(fichier).catch(() => null);
  if (actuel && !actuel.isFile()) throw new ErreurDossierLocal("Ce chemin n’est pas un fichier.", 400);
  if (!actuel && version !== null) throw new ErreurDossierLocal("Le fichier a été supprimé depuis sa lecture.", 409);
  if (actuel && (version === null || empreinte(await readFile(fichier)) !== version)) {
    throw new ErreurDossierLocal("Le fichier a changé sur le disque depuis votre lecture. Rechargez-le avant d’enregistrer.", 409);
  }

  // Ecriture dans un fichier voisin puis renommage : un editeur ou un serveur
  // de dev qui lit au meme moment ne voit jamais un fichier a moitie ecrit.
  const temporaire = `${fichier}.mgs-${randomBytes(6).toString("hex")}.tmp`;
  const poignee = await open(temporaire, "wx", actuel ? actuel.mode & 0o777 : 0o644);
  try {
    await poignee.writeFile(octets);
  } finally {
    await poignee.close();
  }
  try {
    if (actuel) await chmod(temporaire, actuel.mode & 0o777);
    await rename(temporaire, fichier);
  } catch (error) {
    await unlink(temporaire).catch(() => undefined);
    throw error;
  }
  return { chemin, version: empreinte(octets), taille: octets.length, cree: !actuel };
}

export async function statutGitLocal(racine: string, id: string) {
  const dossier = await dossierProjet(racine, id);
  const [branche, statut] = await Promise.all([
    git(dossier, ["rev-parse", "--abbrev-ref", "HEAD"]),
    git(dossier, ["status", "--porcelain=v1"]),
  ]);
  return {
    branche: branche?.trim() || null,
    fichiers: (statut ?? "").split("\n").filter(Boolean).slice(0, 200).map((ligne) => ({
      etat: ligne.slice(0, 2).trim() || "?",
      chemin: ligne.slice(3),
    })),
  };
}
