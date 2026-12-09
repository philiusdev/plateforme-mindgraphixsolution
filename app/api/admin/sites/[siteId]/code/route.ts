import { NextResponse } from "next/server";
import { randomUUID } from "node:crypto";
import { z } from "zod";

import { journaliserAction } from "@/lib/admin-journal";
import { exigerCodePersonnel, exigerReauthentification } from "@/lib/admin-step-up-http";
import { jetonsSite, type JetonsSite } from "@/lib/comptes-fournisseurs";
import { roleAutorisePermission } from "@/lib/permissions-administration";
import {
  brancheDeveloppementValide,
  cheminSensible,
  cheminValide,
  masquerSecrets,
  verifierVariablesPreview,
} from "@/lib/github-source-safety";
import { requirePlatformPermission } from "@/lib/platform-admin-auth";
import { getAdminClient } from "@/lib/supabase-admin";
import {
  creerEntreesArbreCommit,
  FICHIERS_COMMIT_MAX,
  TAILLE_COMMIT_TOTAL_MAX,
  verifierFichiersCommit,
} from "@/services/site-multi-file-commit";

/**
 * Explorateur et editeur de source d'un site client.
 *
 * ---------------------------------------------------------------------------
 * CE QUE CETTE ROUTE GARANTIT, ET POURQUOI
 * ---------------------------------------------------------------------------
 * Le code d'un site client est heberge dans un depot GitHub prive, pas dans la
 * base MGS. Cette route ne fait donc que relayer GitHub, avec cinq garde-fous
 * qui ne dependent pas du navigateur :
 *
 *   1. Aucun commit direct sur la branche principale. Les commits partent sur
 *      une branche `mgs/development/<site>/...` ; seule une pull request peut
 *      publier en production, avec le role `production.deploy` et une
 *      reauthentification renforcee.
 *   2. Aucun secret ne sort. Les fichiers d'environnement et de credentials
 *      sont refuses a la lecture comme a l'ecriture, et les motifs probables de
 *      cle sont masques avant l'envoi au navigateur.
 *   3. Les previews Vercel doivent etre saines avant toute ecriture. Une
 *      branche de developpement deploie automatiquement ; si l'environnement
 *      Preview/Development contient un secret de production, ecrire reviendrait
 *      a l'exposer dans un build non protege.
 *   4. Chaque commit verifie le SHA lu par l'editeur. Deux personnes qui
 *      modifient le meme fichier ne s'ecrasent pas en silence.
 *   5. Toute ecriture exige le code de securite personnel ; fusionner une pull
 *      request demande aussi une confirmation recente par e-mail. Une session
 *      volee ne suffit donc pas a modifier ou publier le depot d'un client.
 *
 * Le serveur MGS n'execute jamais le code du site : il lit et ecrit des
 * fichiers. C'est la limite volontaire de cette fonctionnalite.
 */

export const maxDuration = 60;

const paramsSchema = z.object({ siteId: z.string().uuid() });
const querySchema = z.object({
  path: z.string().max(1_500).optional().default(""),
  branch: z.string().min(1).max(200).optional(),
  mode: z.enum(["directory", "files"]).optional().default("directory"),
});

const DELAI_REQUETE_MS = 8_000;
const TAILLE_FICHIER_MAX = 512 * 1024;
const ENTREES_MAX = 500;
const FICHIERS_DEPOT_MAX = 1_000;
const BRANCHES_PAR_SITE_MAX = 10;
const CORPS_MUTATION_MAX = TAILLE_COMMIT_TOTAL_MAX * 6 + 65_536;
const BRANCHE_DEV = (siteId: string) => `mgs/development/${siteId}/`;

const mutationSchema = z.object({
  action: z.enum([
    "create_branch",
    "create_pull_request",
    "commit_files",
    "merge_pull_request",
    "rename_file",
    "delete_file",
  ]).optional().default("create_branch"),
  branch: z.string().min(1).max(200).optional(),
  reviewed_head_sha: z.string().regex(/^[a-f0-9]{40}$/i).optional(),
  source_path: z.string().min(1).max(1_500).optional(),
  target_path: z.string().min(1).max(1_500).optional(),
  source_sha: z.string().regex(/^[a-f0-9]{40}$/i).optional(),
  title: z.string().trim().min(3).max(120).optional(),
  body: z.string().max(2_000).optional(),
  message: z.string().trim().min(3).max(120).regex(/^[^\r\n\u0000-\u001f\u007f]+$/).optional(),
  files: z.array(z.object({
    path: z.string().min(1).max(1_500),
    content: z.string().max(TAILLE_FICHIER_MAX),
    sha: z.string().regex(/^[a-f0-9]{40}$/i).nullable(),
  }).strict()).min(1).max(FICHIERS_COMMIT_MAX).optional(),
}).strict();

const fichierSchema = z.object({
  path: z.string().min(1).max(1_500),
  branch: z.string().min(1).max(200),
  content: z.string().max(TAILLE_FICHIER_MAX),
  sha: z.string().regex(/^[a-f0-9]{40}$/i).nullable(),
  message: z.string().trim().min(3).max(120).regex(/^[^\r\n\u0000-\u001f\u007f]+$/),
}).strict();

type GitHubEntry = {
  name?: unknown;
  path?: unknown;
  type?: unknown;
  size?: unknown;
  encoding?: unknown;
  content?: unknown;
  sha?: unknown;
};

type RepoLie = {
  owner: string;
  repo: string;
  base: string;
  vercelProjectId: string | null;
  siteName: string;
  /** Jetons du compte qui heberge le site : personnel ou plateforme. */
  jetons: JetonsSite;
};

async function lireDepot(siteId: string): Promise<RepoLie | NextResponse> {
  const { data: site, error } = await getAdminClient()
    .from("sites")
    .select("name,github_repository,vercel_project_id")
    .eq("id", siteId)
    .maybeSingle();
  if (error) {
    console.error("[mgs-code] Lecture du site impossible.", error.message);
    return NextResponse.json({ error: "Le dépôt du site est indisponible." }, { status: 503 });
  }
  if (!site) return NextResponse.json({ error: "Site introuvable." }, { status: 404 });
  if (typeof site.github_repository !== "string") {
    return NextResponse.json({ error: "Aucun dépôt GitHub n’est associé à ce site." }, { status: 409 });
  }
  const [owner, repo] = site.github_repository.split("/");
  if (!owner || !repo || !/^[A-Za-z0-9_.-]+$/.test(owner) || !/^[A-Za-z0-9_.-]+$/.test(repo)) {
    return NextResponse.json({ error: "La référence du dépôt associé est invalide." }, { status: 409 });
  }
  return {
    owner,
    repo,
    base: `https://api.github.com/repos/${encodeURIComponent(owner)}/${encodeURIComponent(repo)}`,
    vercelProjectId: typeof site.vercel_project_id === "string" ? site.vercel_project_id : null,
    siteName: site.name,
    jetons: await jetonsSite(siteId),
  };
}

function githubToken(depot: RepoLie): string | NextResponse {
  return depot.jetons.githubToken || NextResponse.json(
    { error: depot.jetons.erreur ?? "L’intégration GitHub n’est pas configurée côté serveur." },
    { status: 503 },
  );
}

/**
 * Verifie que les environnements Preview/Development du projet Vercel ne
 * contiennent aucun secret. Sans cette verification, ecrire sur une branche
 * reviendrait a faire construire du code non relu avec des identifiants de
 * production accessibles au build.
 */
async function verifierIsolationPreview(depot: RepoLie): Promise<NextResponse | null> {
  if (!depot.vercelProjectId) {
    // Aucun projet Vercel lie : aucun deploiement de branche ne sera construit,
    // donc aucune preview a proteger. Bloquer ici rendrait l'editeur
    // inutilisable sur un depot sans projet, sans rien gagner en securite.
    return null;
  }
  const token = depot.jetons.vercelToken;
  if (!token) {
    return NextResponse.json({ error: "Vérification des variables Vercel impossible; création de branche et commit bloqués par sécurité." }, { status: 503 });
  }
  const endpoint = new URL(`https://api.vercel.com/v9/projects/${encodeURIComponent(depot.vercelProjectId)}/env`);
  endpoint.searchParams.set("limit", "100");
  const teamId = depot.jetons.vercelTeamId;
  if (teamId) endpoint.searchParams.set("teamId", teamId);

  let response: Response;
  try {
    response = await fetch(endpoint, {
      headers: { Authorization: ["Bearer", token].join(" ") },
      cache: "no-store",
      signal: AbortSignal.timeout(DELAI_REQUETE_MS),
    });
  } catch (error) {
    console.error("[mgs-code] Audit des variables de preview Vercel impossible.", error);
    return NextResponse.json({ error: "Vérification Vercel indisponible; aucune écriture Git effectuée." }, { status: 503 });
  }
  if (!response.ok) {
    await response.body?.cancel();
    console.error("[mgs-code] Vercel refuse la vérification des variables du projet.", response.status);
    return NextResponse.json({ error: "La configuration Vercel ne peut pas être vérifiée; aucune écriture Git effectuée." }, { status: 503 });
  }

  let resultat: { envs?: unknown };
  try {
    resultat = await response.json() as typeof resultat;
  } catch {
    return NextResponse.json({ error: "Réponse Vercel illisible; écriture Git bloquée." }, { status: 503 });
  }
  const securiteVariables = verifierVariablesPreview(resultat.envs);
  if (securiteVariables === "unknown") {
    return NextResponse.json({ error: "La liste des variables Vercel est incomplète; écriture Git bloquée." }, { status: 503 });
  }
  if (securiteVariables === "unsafe") {
    return NextResponse.json({
      error: "Des secrets à privilèges élevés sont configurés en Preview/Development. Retirez-les de ces environnements puis réessayez.",
    }, { status: 409 });
  }
  return null;
}

function apiPath(path: string): string {
  return path.split("/").map(encodeURIComponent).join("/");
}

async function lireCorpsLimite(request: Request, maximum: number): Promise<string | null> {
  const reader = request.body?.getReader();
  if (!reader) return "";
  const morceaux: Uint8Array[] = [];
  let taille = 0;
  while (true) {
    const { done, value } = await reader.read();
    if (done) break;
    taille += value.byteLength;
    if (taille > maximum) {
      await reader.cancel();
      return null;
    }
    morceaux.push(value);
  }
  const corps = Buffer.concat(morceaux.map((morceau) => Buffer.from(morceau)));
  return new TextDecoder("utf-8", { fatal: true }).decode(corps);
}

/**
 * Erreur GitHub qui conserve le statut HTTP.
 *
 * Un 404 n'est pas une panne : c'est un chemin absent de la branche. L'editeur
 * s'en sert pour revenir a la racine quand un depot n'a pas le dossier deploye.
 */
class ErreurGitHub extends Error {
  constructor(readonly statut: number) {
    super(`GitHub status ${statut}`);
  }
}

async function githubJson<T>(url: URL, token: string, init?: RequestInit): Promise<T> {
  const response = await fetch(url, {
    ...init,
    headers: {
      Accept: "application/vnd.github+json",
      Authorization: ["Bearer", token].join(" "),
      "X-GitHub-Api-Version": "2022-11-28",
      ...(init?.headers ?? {}),
    },
    cache: "no-store",
    signal: init?.signal ?? AbortSignal.timeout(DELAI_REQUETE_MS),
  });
  if (!response.ok) throw new ErreurGitHub(response.status);
  return await response.json() as T;
}

async function lireCorpsJson(
  request: Request,
  maximum: number,
): Promise<{ ok: true; body: unknown } | { ok: false; response: NextResponse }> {
  const length = Number(request.headers.get("content-length") ?? "0");
  if (Number.isFinite(length) && length > maximum) {
    return { ok: false, response: NextResponse.json({ error: "La requête dépasse la taille autorisée." }, { status: 413 }) };
  }
  let raw: string | null;
  try {
    raw = await lireCorpsLimite(request, maximum);
  } catch {
    return { ok: false, response: NextResponse.json({ error: "Le corps de la requête n’est pas un texte UTF-8 valide." }, { status: 400 }) };
  }
  if (raw === null) {
    return { ok: false, response: NextResponse.json({ error: "La requête dépasse la taille autorisée." }, { status: 413 }) };
  }
  try {
    return { ok: true, body: JSON.parse(raw) };
  } catch {
    return { ok: false, response: NextResponse.json({ error: "Requête JSON invalide." }, { status: 400 }) };
  }
}

export async function GET(
  request: Request,
  context: { params: Promise<{ siteId: string }> },
) {
  const authorization = await requirePlatformPermission(request, "development.view");
  if ("response" in authorization) return authorization.response;
  if (!roleAutorisePermission(authorization.role, "github.view")) {
    return NextResponse.json({ error: "Accès au dépôt refusé." }, { status: 403 });
  }

  const params = paramsSchema.safeParse(await context.params);
  if (!params.success) {
    return NextResponse.json({ error: "Identifiant de site invalide." }, { status: 400 });
  }
  const url = new URL(request.url);
  const parsed = querySchema.safeParse({
    path: url.searchParams.get("path") ?? "",
    branch: url.searchParams.get("branch") ?? undefined,
    mode: url.searchParams.get("mode") ?? undefined,
  });
  if (!parsed.success || !cheminValide(parsed.data.path)) {
    return NextResponse.json({ error: "Identifiant ou chemin de fichier invalide." }, { status: 400 });
  }
  if (parsed.data.path && cheminSensible(parsed.data.path)) {
    return NextResponse.json({ error: "Ce chemin est masqué car il peut contenir des credentials." }, { status: 403 });
  }

  const depot = await lireDepot(params.data.siteId);
  if (depot instanceof NextResponse) return depot;
  const token = githubToken(depot);
  if (token instanceof NextResponse) return token;

  try {
    const repository = await githubJson<{ default_branch?: unknown }>(new URL(depot.base), token);
    if (typeof repository.default_branch !== "string" || !repository.default_branch) {
      throw new Error("GitHub did not return the default branch");
    }
    const branch = parsed.data.branch ?? repository.default_branch;
    // La branche principale reste consultable : c'est elle que l'editeur ouvre
    // par defaut, en lecture seule, pour montrer ce qui est reellement en ligne.
    // Seule l'ecriture y est interdite (voir PUT). Les autres branches doivent
    // etre des branches de developpement MGS : sans cela, la console pourrait
    // lire n'importe quelle branche poussee par un tiers.
    if (branch !== repository.default_branch && !brancheDeveloppementValide(params.data.siteId, branch)) {
      return NextResponse.json({
        error: "Seules les branches de développement MGS sont consultables ici.",
        code: "BRANCHE_NON_CONSULTABLE",
        default_branch: repository.default_branch,
      }, { status: 403 });
    }
    if (parsed.data.mode === "files") {
      const treeUrl = new URL(`${depot.base}/git/trees/${encodeURIComponent(branch)}`);
      treeUrl.searchParams.set("recursive", "1");
      const tree = await githubJson<{ truncated?: unknown; tree?: unknown }>(treeUrl, token);
      if (tree.truncated === true || !Array.isArray(tree.tree)) {
        return NextResponse.json({
          error: "La liste des fichiers est trop volumineuse pour la recherche rapide.",
          code: "LISTE_FICHIERS_INCOMPLETE",
        }, { status: 413, headers: { "Cache-Control": "no-store, private" } });
      }
      const tousLesFichiers = tree.tree.flatMap((item) => {
        if (!item || typeof item !== "object") return [];
        const entree = item as { type?: unknown; path?: unknown };
        if (
          entree.type !== "blob" ||
          typeof entree.path !== "string" ||
          entree.path.length > 1_500 ||
          !cheminValide(entree.path) ||
          cheminSensible(entree.path)
        ) return [];
        return [entree.path];
      }).sort((a, b) => a.localeCompare(b));
      return NextResponse.json({
        kind: "files",
        branch,
        files: tousLesFichiers.slice(0, FICHIERS_DEPOT_MAX),
        truncated: tousLesFichiers.length > FICHIERS_DEPOT_MAX,
      }, { headers: { "Cache-Control": "no-store, private" } });
    }
    const endpoint = new URL(`${depot.base}/contents${parsed.data.path ? `/${apiPath(parsed.data.path)}` : ""}`);
    endpoint.searchParams.set("ref", branch);
    const entry = await githubJson<GitHubEntry | GitHubEntry[]>(endpoint, token);

    if (Array.isArray(entry)) {
      const entries = entry.flatMap((item) => {
        if (
          typeof item.name !== "string" ||
          typeof item.path !== "string" ||
          item.path.length > 1_500 ||
          !cheminValide(item.path) ||
          (item.type !== "file" && item.type !== "dir") ||
          cheminSensible(item.path)
        ) return [];
        return [{
          name: item.name,
          path: item.path,
          type: item.type,
          size: typeof item.size === "number" ? item.size : null,
        }];
      }).sort((a, b) => {
        if (a.type !== b.type) return a.type === "dir" ? -1 : 1;
        return a.name.localeCompare(b.name);
      }).slice(0, ENTREES_MAX);

      return NextResponse.json({
        kind: "directory",
        path: parsed.data.path,
        branch,
        default_branch: repository.default_branch,
        entries,
        truncated: entry.length > ENTREES_MAX,
      }, { headers: { "Cache-Control": "no-store, private" } });
    }

    if (
      entry.type !== "file" ||
      entry.path !== parsed.data.path ||
      typeof entry.size !== "number" ||
      entry.size > TAILLE_FICHIER_MAX ||
      entry.encoding !== "base64" ||
      typeof entry.content !== "string"
    ) {
      return NextResponse.json({ error: "Fichier non texte ou trop volumineux pour la consultation intégrée." }, { status: 415 });
    }

    const bytes = Buffer.from(entry.content, "base64");
    if (bytes.length > TAILLE_FICHIER_MAX || bytes.includes(0)) {
      return NextResponse.json({ error: "Fichier binaire ou trop volumineux pour la consultation intégrée." }, { status: 415 });
    }
    let source: string;
    try {
      source = new TextDecoder("utf-8", { fatal: true }).decode(bytes);
    } catch {
      return NextResponse.json({ error: "Le fichier n’est pas un texte UTF-8 consultable." }, { status: 415 });
    }
    const masque = masquerSecrets(source);
    return NextResponse.json({
      kind: "file",
      path: parsed.data.path,
      branch,
      default_branch: repository.default_branch,
      content: masque.contenu,
      secrets_masked: masque.masquages,
      sha: typeof entry.sha === "string" ? entry.sha : null,
      read_only: !parsed.data.branch || branch === repository.default_branch,
    }, { headers: { "Cache-Control": "no-store, private" } });
  } catch (error) {
    if (error instanceof ErreurGitHub && error.statut === 404) {
      return NextResponse.json(
        { error: "Ce chemin n’existe pas dans cette branche du dépôt." },
        { status: 404, headers: { "Cache-Control": "no-store, private" } },
      );
    }
    console.error("[mgs-code] Consultation GitHub impossible.", error);
    return NextResponse.json({ error: "GitHub ne peut pas fournir ce chemin du dépôt." }, { status: 503 });
  }
}

export async function POST(
  request: Request,
  context: { params: Promise<{ siteId: string }> },
) {
  const authorization = await requirePlatformPermission(request, "development.edit");
  if ("response" in authorization) return authorization.response;
  if (
    !roleAutorisePermission(authorization.role, "github.manage") ||
    !roleAutorisePermission(authorization.role, "development.edit")
  ) {
    return NextResponse.json({ error: "La création de branches de développement est interdite." }, { status: 403 });
  }
  // Ecrire dans le depot d'un site client engage le code qui sera deploye :
  // une session volee ne doit pas pouvoir le faire sans le code recu par e-mail.
  const reauthentification = await exigerCodePersonnel(request, authorization.email);
  if (reauthentification) return reauthentification;
  const params = paramsSchema.safeParse(await context.params);
  if (!params.success) {
    return NextResponse.json({ error: "Identifiant de site invalide." }, { status: 400 });
  }
  const corps = await lireCorpsJson(request, CORPS_MUTATION_MAX);
  if (!corps.ok) return corps.response;
  const parsed = mutationSchema.safeParse(corps.body);
  if (!parsed.success) return NextResponse.json({ error: "Demande de développement invalide." }, { status: 400 });

  const depot = await lireDepot(params.data.siteId);
  if (depot instanceof NextResponse) return depot;
  const token = githubToken(depot);
  if (token instanceof NextResponse) return token;
  const isolation = await verifierIsolationPreview(depot);
  if (isolation) return isolation;

  try {
    const repo = await githubJson<{ default_branch?: unknown }>(new URL(depot.base), token);
    if (typeof repo.default_branch !== "string" || !repo.default_branch) {
      throw new Error("GitHub did not return the default branch");
    }
    if (parsed.data.action === "rename_file" || parsed.data.action === "delete_file") {
      const { branch, source_path: sourcePath, target_path: targetPath, source_sha: sourceSha } = parsed.data;
      if (
        !branch ||
        !brancheDeveloppementValide(params.data.siteId, branch) ||
        branch === repo.default_branch ||
        !sourcePath ||
        !sourceSha ||
        !cheminValide(sourcePath) ||
        cheminSensible(sourcePath) ||
        (parsed.data.action === "rename_file" && (
          !targetPath ||
          !cheminValide(targetPath) ||
          cheminSensible(targetPath) ||
          targetPath === sourcePath ||
          targetPath.startsWith(`${sourcePath}/`) ||
          sourcePath.startsWith(`${targetPath}/`)
        )) ||
        (parsed.data.action === "delete_file" && targetPath !== undefined)
      ) {
        return NextResponse.json({ error: "Branche ou chemin de fichier invalide." }, { status: 400 });
      }

      const branchRef = encodeURIComponent(`heads/${branch}`);
      const branchHead = await githubJson<{ object?: { sha?: unknown } }>(
        new URL(`${depot.base}/git/ref/${branchRef}`),
        token,
      );
      const parentSha = branchHead.object?.sha;
      if (typeof parentSha !== "string" || !/^[a-f0-9]{40}$/i.test(parentSha)) {
        return NextResponse.json({ error: "La branche de développement est introuvable." }, { status: 409 });
      }

      const sourceUrl = new URL(`${depot.base}/contents/${apiPath(sourcePath)}`);
      sourceUrl.searchParams.set("ref", branch);
      let source: GitHubEntry;
      try {
        source = await githubJson<GitHubEntry>(sourceUrl, token);
      } catch (error) {
        if (error instanceof ErreurGitHub && error.statut === 404) {
          return NextResponse.json({ error: "Le fichier n’existe plus dans cette branche." }, { status: 404 });
        }
        throw error;
      }
      if (
        source.type !== "file" ||
        source.path !== sourcePath ||
        typeof source.sha !== "string" ||
        source.sha !== sourceSha
      ) {
        return NextResponse.json({ error: "Le fichier a changé depuis son chargement. Rechargez-le avant de continuer." }, { status: 409 });
      }

      if (parsed.data.action === "rename_file" && targetPath) {
        const targetUrl = new URL(`${depot.base}/contents/${apiPath(targetPath)}`);
        targetUrl.searchParams.set("ref", branch);
        try {
          await githubJson<GitHubEntry>(targetUrl, token);
          return NextResponse.json({ error: "Un fichier existe déjà à cet emplacement." }, { status: 409 });
        } catch (error) {
          if (!(error instanceof ErreurGitHub) || error.statut !== 404) throw error;
        }
      }

      const parentCommit = await githubJson<{ tree?: { sha?: unknown } }>(
        new URL(`${depot.base}/git/commits/${encodeURIComponent(parentSha)}`),
        token,
      );
      const baseTree = parentCommit.tree?.sha;
      if (typeof baseTree !== "string" || !/^[a-f0-9]{40}$/i.test(baseTree)) {
        throw new Error("GitHub did not return a valid base tree");
      }
      const sourceTree = await githubJson<{
        truncated?: unknown;
        tree?: { path?: unknown; type?: unknown; mode?: unknown; sha?: unknown }[];
      }>(
        new URL(`${depot.base}/git/trees/${encodeURIComponent(baseTree)}?recursive=1`),
        token,
      );
      if (sourceTree.truncated === true || !Array.isArray(sourceTree.tree)) {
        return NextResponse.json({ error: "L’arborescence du dépôt est incomplète; l’opération est bloquée." }, { status: 503 });
      }
      const sourceEntry = sourceTree.tree.find((entry) => entry.path === sourcePath);
      if (
        sourceEntry?.type !== "blob" ||
        sourceEntry.sha !== source.sha ||
        (sourceEntry.mode !== "100644" && sourceEntry.mode !== "100755")
      ) {
        return NextResponse.json({ error: "Le fichier ne peut pas être déplacé de façon sûre. Rechargez l’arborescence." }, { status: 409 });
      }
      const treeEntries: {
        path: string;
        mode: "100644" | "100755";
        type: "blob";
        sha: string | null;
      }[] = [{
        path: sourcePath,
        mode: sourceEntry.mode,
        type: "blob",
        sha: null,
      }];
      if (parsed.data.action === "rename_file" && targetPath) {
        treeEntries.push({
          path: targetPath,
          mode: sourceEntry.mode,
          type: "blob",
          sha: source.sha,
        });
      }
      const tree = await githubJson<{ sha?: unknown }>(
        new URL(`${depot.base}/git/trees`),
        token,
        {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ base_tree: baseTree, tree: treeEntries }),
        },
      );
      if (typeof tree.sha !== "string" || !/^[a-f0-9]{40}$/i.test(tree.sha)) {
        throw new Error("GitHub did not return a valid tree");
      }
      const message = parsed.data.action === "delete_file" ? `Supprimer ${sourcePath}` : `Déplacer ${sourcePath}`;
      const commit = await githubJson<{ sha?: unknown }>(
        new URL(`${depot.base}/git/commits`),
        token,
        {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ message, tree: tree.sha, parents: [parentSha] }),
        },
      );
      if (typeof commit.sha !== "string" || !/^[a-f0-9]{40}$/i.test(commit.sha)) {
        throw new Error("GitHub did not return a valid commit");
      }
      try {
        await githubJson(
          new URL(`${depot.base}/git/refs/${apiPath(`heads/${branch}`)}`),
          token,
          {
            method: "PATCH",
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify({ sha: commit.sha, force: false }),
          },
        );
      } catch (error) {
        if (error instanceof ErreurGitHub && (error.statut === 409 || error.statut === 422)) {
          return NextResponse.json({ error: "La branche a changé pendant l’opération. Rechargez le dépôt et réessayez." }, { status: 409 });
        }
        throw error;
      }

      const destination = parsed.data.action === "rename_file" ? targetPath : null;
      await journaliserAction(getAdminClient(), authorization.email, {
        action: parsed.data.action === "delete_file" ? "fichier_developpement_supprime" : "fichier_developpement_deplace",
        cible: "sites",
        cible_id: params.data.siteId,
        avant: { branche: branch, chemin: sourcePath, sha: sourceSha },
        apres: { branche: branch, chemin: destination, sha: commit.sha },
        detail: { site_name: depot.siteName },
      });
      return NextResponse.json({
        branch,
        source_path: sourcePath,
        target_path: destination,
        sha: commit.sha,
        commit_url: `https://github.com/${encodeURIComponent(depot.owner)}/${encodeURIComponent(depot.repo)}/commit/${encodeURIComponent(commit.sha)}`,
      }, { status: 201, headers: { "Cache-Control": "no-store, private" } });
    }
    if (parsed.data.action === "merge_pull_request") {
      if (!roleAutorisePermission(authorization.role, "production.deploy")) {
        return NextResponse.json({ error: "Votre rôle ne permet pas de publier sur la branche principale." }, { status: 403 });
      }

      const confirmationCritique = await exigerReauthentification(request, authorization.email);
      if (confirmationCritique) return confirmationCritique;

      const branch = parsed.data.branch;
      if (!branch || !brancheDeveloppementValide(params.data.siteId, branch) || branch === repo.default_branch) {
        return NextResponse.json({ error: "Seule une branche de développement MGS peut être proposée à la fusion." }, { status: 400 });
      }

      const recherchePull = new URL(`${depot.base}/pulls`);
      recherchePull.searchParams.set("head", `${depot.owner}:${branch}`);
      recherchePull.searchParams.set("base", repo.default_branch);
      recherchePull.searchParams.set("state", "open");
      recherchePull.searchParams.set("per_page", "1");
      const pulls = await githubJson<{
        number?: unknown;
        state?: unknown;
        draft?: unknown;
        merged?: unknown;
        mergeable?: unknown;
        mergeable_state?: unknown;
        head?: { ref?: unknown; sha?: unknown } | null;
        base?: { ref?: unknown } | null;
      }[]>(recherchePull, token);
      const pull = Array.isArray(pulls) ? pulls[0] : null;
      if (
        !pull ||
        typeof pull.number !== "number" ||
        pull.state !== "open" ||
        pull.merged === true ||
        pull.head?.ref !== branch ||
        pull.base?.ref !== repo.default_branch
      ) {
        return NextResponse.json({ error: "Aucune pull request ouverte ne relie cette branche à la branche principale." }, { status: 409 });
      }
      if (pull.draft === true) {
        return NextResponse.json({ error: "Cette pull request est encore en brouillon. Publiez-la sur GitHub avant de la fusionner." }, { status: 409 });
      }
      if (pull.mergeable !== true || pull.mergeable_state !== "clean") {
        return NextResponse.json({
          error: "GitHub ne confirme pas que la pull request est prête. Vérifiez les conflits et les contrôles requis, puis réessayez.",
        }, { status: 409 });
      }
      if (
        typeof pull.head?.sha !== "string" ||
        !/^[a-f0-9]{40}$/i.test(pull.head.sha) ||
        !parsed.data.reviewed_head_sha ||
        pull.head.sha !== parsed.data.reviewed_head_sha
      ) {
        return NextResponse.json({
          error: "Le commit de la pull request a changé depuis votre confirmation. Actualisez l’éditeur et vérifiez à nouveau le code.",
        }, { status: 409 });
      }

      let fusion: { merged?: unknown; sha?: unknown };
      try {
        fusion = await githubJson<{ merged?: unknown; sha?: unknown }>(
          new URL(`${depot.base}/pulls/${pull.number}/merge`),
          token,
          {
            method: "PUT",
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify({ merge_method: "squash", sha: parsed.data.reviewed_head_sha }),
          },
        );
      } catch (error) {
        if (error instanceof ErreurGitHub && (error.statut === 409 || error.statut === 422)) {
          return NextResponse.json({
            error: "GitHub a refusé la fusion : le commit ou les conditions de la pull request ont changé. Actualisez et vérifiez à nouveau.",
          }, { status: 409 });
        }
        throw error;
      }
      if (fusion.merged !== true || typeof fusion.sha !== "string" || !/^[a-f0-9]{40}$/i.test(fusion.sha)) {
        return NextResponse.json({ error: "GitHub n’a pas confirmé la fusion. Vérifiez l’état de la pull request avant de réessayer." }, { status: 502 });
      }

      await journaliserAction(getAdminClient(), authorization.email, {
        action: "pull_request_fusionnee_production",
        cible: "sites",
        cible_id: params.data.siteId,
        avant: { branche: branch, base: repo.default_branch, numero: pull.number, head_sha: parsed.data.reviewed_head_sha },
        apres: { fusionnee: true, sha: fusion.sha, methode: "squash" },
        detail: { site_name: depot.siteName },
      });
      return NextResponse.json({
        branch,
        base_branch: repo.default_branch,
        number: pull.number,
        merged: true,
        sha: fusion.sha,
        commit_url: `https://github.com/${encodeURIComponent(depot.owner)}/${encodeURIComponent(depot.repo)}/commit/${encodeURIComponent(fusion.sha)}`,
      }, { headers: { "Cache-Control": "no-store, private" } });
    }
    if (parsed.data.action === "create_pull_request") {
      const branch = parsed.data.branch;
      const title = parsed.data.title?.trim();
      const bodyText = parsed.data.body ?? "";
      if (
        !branch ||
        !brancheDeveloppementValide(params.data.siteId, branch) ||
        branch === repo.default_branch ||
        !title ||
        masquerSecrets(`${title}\n${bodyText}`).masquages > 0
      ) {
        return NextResponse.json({ error: "Branche, titre ou description de pull request invalide." }, { status: 400 });
      }
      const ref = encodeURIComponent(`heads/${branch}`);
      const branchHead = await githubJson<{ object?: { sha?: unknown } }>(
        new URL(`${depot.base}/git/ref/${ref}`),
        token,
      );
      if (typeof branchHead.object?.sha !== "string" || !/^[a-f0-9]{40}$/i.test(branchHead.object.sha)) {
        return NextResponse.json({ error: "La branche de développement est introuvable." }, { status: 409 });
      }
      const comparisonPath = `${depot.base}/compare/${encodeURIComponent(repo.default_branch)}...${encodeURIComponent(branch)}`;
      const comparison = await githubJson<{ ahead_by?: unknown }>(new URL(comparisonPath), token);
      if (typeof comparison.ahead_by !== "number" || comparison.ahead_by < 1) {
        return NextResponse.json({ error: "La branche ne contient aucun commit à proposer." }, { status: 409 });
      }
      const recherchePull = new URL(`${depot.base}/pulls`);
      recherchePull.searchParams.set("head", `${depot.owner}:${branch}`);
      recherchePull.searchParams.set("base", repo.default_branch);
      recherchePull.searchParams.set("state", "open");
      recherchePull.searchParams.set("per_page", "1");
      const existantes = await githubJson<{ number?: unknown }[]>(recherchePull, token);
      if (Array.isArray(existantes) && typeof existantes[0]?.number === "number") {
        const number = existantes[0].number;
        return NextResponse.json({
          branch,
          number,
          url: `https://github.com/${encodeURIComponent(depot.owner)}/${encodeURIComponent(depot.repo)}/pull/${number}`,
          merged: false,
          existing: true,
        }, { headers: { "Cache-Control": "no-store, private" } });
      }
      const pull = await githubJson<{ number?: unknown }>(
        new URL(`${depot.base}/pulls`),
        token,
        {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            title,
            body: bodyText,
            head: branch,
            base: repo.default_branch,
          }),
        },
      );
      if (typeof pull.number !== "number") throw new Error("GitHub did not return the pull request number");
      const pullUrl = `https://github.com/${encodeURIComponent(depot.owner)}/${encodeURIComponent(depot.repo)}/pull/${pull.number}`;
      await journaliserAction(getAdminClient(), authorization.email, {
        action: "pull_request_developpement_creee",
        cible: "sites",
        cible_id: params.data.siteId,
        apres: { branche: branch, base: repo.default_branch, numero: pull.number },
        detail: { site_name: depot.siteName },
      });
      return NextResponse.json({
        branch,
        number: pull.number,
        url: pullUrl,
        merged: false,
      }, { status: 201, headers: { "Cache-Control": "no-store, private" } });
    }
    if (parsed.data.action === "commit_files") {
      const { branch, message, files } = parsed.data;
      if (
        !branch ||
        !brancheDeveloppementValide(params.data.siteId, branch) ||
        branch === repo.default_branch ||
        !message ||
        !files
      ) {
        return NextResponse.json({ error: "Branche ou lot de fichiers invalide." }, { status: 400 });
      }
      const validation = verifierFichiersCommit(files);
      if (!validation.valid) {
        return NextResponse.json({ error: validation.message }, { status: validation.status });
      }

      const branchRef = encodeURIComponent(`heads/${branch}`);
      const branchHead = await githubJson<{ object?: { sha?: unknown } }>(
        new URL(`${depot.base}/git/ref/${branchRef}`),
        token,
      );
      const parentSha = branchHead.object?.sha;
      if (typeof parentSha !== "string" || !/^[a-f0-9]{40}$/i.test(parentSha)) {
        return NextResponse.json({ error: "La branche de développement est introuvable." }, { status: 409 });
      }

      const fichiersActuels = await Promise.all(files.map(async (file) => {
        const endpoint = new URL(`${depot.base}/contents/${apiPath(file.path)}`);
        endpoint.searchParams.set("ref", branch);
        const response = await fetch(endpoint, {
          headers: {
            Accept: "application/vnd.github+json",
            Authorization: ["Bearer", token].join(" "),
            "X-GitHub-Api-Version": "2022-11-28",
          },
          cache: "no-store",
          signal: AbortSignal.timeout(DELAI_REQUETE_MS),
        });
        if (response.ok) {
          const actuel = await response.json() as GitHubEntry;
          if (actuel.type !== "file" || actuel.path !== file.path || typeof actuel.sha !== "string") {
            throw new Error("GitHub returned a non-regular file");
          }
          return actuel.sha;
        }
        if (response.status === 404) {
          await response.body?.cancel();
          return null;
        }
        await response.body?.cancel();
        throw new Error(`GitHub status ${response.status}`);
      }));
      if (fichiersActuels.some((sha, index) => sha !== files[index].sha)) {
        return NextResponse.json({
          error: "Un ou plusieurs fichiers ont changé dans GitHub. Rechargez les fichiers avant de réessayer.",
        }, { status: 409 });
      }

      const parentCommit = await githubJson<{ tree?: { sha?: unknown } }>(
        new URL(`${depot.base}/git/commits/${encodeURIComponent(parentSha)}`),
        token,
      );
      const baseTree = parentCommit.tree?.sha;
      if (typeof baseTree !== "string" || !/^[a-f0-9]{40}$/i.test(baseTree)) {
        throw new Error("GitHub did not return a valid base tree");
      }
      const tree = await githubJson<{
        sha?: unknown;
        tree?: { path?: unknown; sha?: unknown }[];
      }>(
        new URL(`${depot.base}/git/trees`),
        token,
        {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            base_tree: baseTree,
            tree: creerEntreesArbreCommit(files),
          }),
        },
      );
      if (typeof tree.sha !== "string" || !/^[a-f0-9]{40}$/i.test(tree.sha)) {
        throw new Error("GitHub did not return a valid tree");
      }
      const fichiersCrees = files.map((file) => {
        const sha = tree.tree?.find((entry) => entry.path === file.path)?.sha;
        if (typeof sha !== "string" || !/^[a-f0-9]{40}$/i.test(sha)) {
          throw new Error("GitHub did not return a valid file SHA");
        }
        return { path: file.path, sha };
      });
      const commit = await githubJson<{ sha?: unknown }>(
        new URL(`${depot.base}/git/commits`),
        token,
        {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            message,
            tree: tree.sha,
            parents: [parentSha],
          }),
        },
      );
      if (typeof commit.sha !== "string" || !/^[a-f0-9]{40}$/i.test(commit.sha)) {
        throw new Error("GitHub did not return a valid commit");
      }
      try {
        await githubJson(
          new URL(`${depot.base}/git/refs/${apiPath(`heads/${branch}`)}`),
          token,
          {
            method: "PATCH",
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify({ sha: commit.sha, force: false }),
          },
        );
      } catch (error) {
        if (
          error instanceof Error &&
          (error.message === "GitHub status 409" || error.message === "GitHub status 422")
        ) {
          return NextResponse.json({
            error: "La branche a avancé pendant la création du commit. Rechargez les fichiers et recommencez.",
          }, { status: 409 });
        }
        throw error;
      }

      await journaliserAction(getAdminClient(), authorization.email, {
        action: "fichiers_developpement_commites",
        cible: "sites",
        cible_id: params.data.siteId,
        apres: { branche: branch, chemins: files.map((file) => file.path), sha: commit.sha },
        detail: { message },
      });
      return NextResponse.json({
        branch,
        paths: files.map((file) => file.path),
        files: fichiersCrees,
        sha: commit.sha,
        commit_url: `https://github.com/${encodeURIComponent(depot.owner)}/${encodeURIComponent(depot.repo)}/commit/${encodeURIComponent(commit.sha)}`,
      }, { status: 201, headers: { "Cache-Control": "no-store, private" } });
    }

    const branches = await githubJson<{ name?: unknown }[]>(
      new URL(`${depot.base}/branches?per_page=100`),
      token,
    );
    const prefix = BRANCHE_DEV(params.data.siteId);
    if (!Array.isArray(branches) || branches.length >= 100) {
      return NextResponse.json({
        error: "Le nombre de branches du dépôt ne peut pas être vérifié de manière sûre.",
      }, { status: 503 });
    }
    const branchesSite = branches.filter((branch) =>
      typeof branch.name === "string" && branch.name.startsWith(prefix),
    ).length;
    if (branchesSite >= BRANCHES_PAR_SITE_MAX) {
      return NextResponse.json({
        error: `Limite de ${BRANCHES_PAR_SITE_MAX} branches de développement par site atteinte.`,
      }, { status: 409 });
    }
    const ref = encodeURIComponent(`heads/${repo.default_branch}`);
    const head = await githubJson<{ object?: { sha?: unknown } }>(new URL(`${depot.base}/git/ref/${ref}`), token);
    if (typeof head.object?.sha !== "string" || !/^[a-f0-9]{40}$/i.test(head.object.sha)) {
      throw new Error("GitHub did not return a valid branch head");
    }
    const branch = `${BRANCHE_DEV(params.data.siteId)}${randomUUID().slice(0, 8)}`;
    await githubJson(new URL(`${depot.base}/git/refs`), token, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ ref: `refs/heads/${branch}`, sha: head.object.sha }),
    });
    await journaliserAction(getAdminClient(), authorization.email, {
      action: "branche_developpement_creee",
      cible: "sites",
      cible_id: params.data.siteId,
      apres: { branche: branch, base: repo.default_branch },
    });
    return NextResponse.json({
      branch,
      base_branch: repo.default_branch,
      url: `https://github.com/${encodeURIComponent(depot.owner)}/${encodeURIComponent(depot.repo)}/tree/${branch.split("/").map(encodeURIComponent).join("/")}`,
    }, { status: 201, headers: { "Cache-Control": "no-store, private" } });
  } catch (error) {
    console.error("[mgs-code] Opération de développement GitHub impossible.", error);
    return NextResponse.json({ error: "L’opération de développement n’a pas pu être effectuée." }, { status: 502 });
  }
}

export async function PUT(
  request: Request,
  context: { params: Promise<{ siteId: string }> },
) {
  const authorization = await requirePlatformPermission(request, "development.edit");
  if ("response" in authorization) return authorization.response;
  if (
    !roleAutorisePermission(authorization.role, "github.manage") ||
    !roleAutorisePermission(authorization.role, "development.edit")
  ) {
    return NextResponse.json({ error: "La modification de fichiers est interdite." }, { status: 403 });
  }
  const reauthentification = await exigerCodePersonnel(request, authorization.email);
  if (reauthentification) return reauthentification;
  const params = paramsSchema.safeParse(await context.params);
  if (!params.success) {
    return NextResponse.json({ error: "Identifiant de site invalide." }, { status: 400 });
  }
  const corps = await lireCorpsJson(request, CORPS_MUTATION_MAX);
  if (!corps.ok) return corps.response;
  const parsed = fichierSchema.safeParse(corps.body);
  if (!parsed.success || !cheminValide(parsed.data.path)) {
    return NextResponse.json({ error: "Fichier ou contenu invalide." }, { status: 400 });
  }
  if (cheminSensible(parsed.data.path)) {
    return NextResponse.json({ error: "Les fichiers de credentials ne peuvent pas être enregistrés depuis cet éditeur." }, { status: 403 });
  }
  if (!brancheDeveloppementValide(params.data.siteId, parsed.data.branch)) {
    return NextResponse.json({ error: "Les modifications sont limitées aux branches de développement MGS." }, { status: 403 });
  }
  const contenu = Buffer.from(parsed.data.content, "utf8");
  if (contenu.length > TAILLE_FICHIER_MAX || contenu.includes(0)) {
    return NextResponse.json({ error: "Fichier binaire ou supérieur à 512 Kio." }, { status: 415 });
  }
  const masque = masquerSecrets(parsed.data.content);
  if (masque.masquages > 0) {
    return NextResponse.json({
      error: "Le contenu ressemble à un secret. Retirez cette valeur avant d’enregistrer.",
    }, { status: 422 });
  }

  const depot = await lireDepot(params.data.siteId);
  if (depot instanceof NextResponse) return depot;
  const token = githubToken(depot);
  if (token instanceof NextResponse) return token;
  const isolation = await verifierIsolationPreview(depot);
  if (isolation) return isolation;

  try {
    const repository = await githubJson<{ default_branch?: unknown }>(new URL(depot.base), token);
    if (typeof repository.default_branch !== "string" || repository.default_branch === parsed.data.branch) {
      return NextResponse.json({ error: "La branche principale est protégée et ne peut pas être modifiée depuis cet éditeur." }, { status: 403 });
    }
    const ref = encodeURIComponent(`heads/${parsed.data.branch}`);
    const branchHead = await githubJson<{ object?: { sha?: unknown } }>(
      new URL(`${depot.base}/git/ref/${ref}`),
      token,
    );
    if (typeof branchHead.object?.sha !== "string" || !/^[a-f0-9]{40}$/i.test(branchHead.object.sha)) {
      return NextResponse.json({ error: "La branche de développement est introuvable ou invalide." }, { status: 409 });
    }
    const fileUrl = new URL(`${depot.base}/contents/${apiPath(parsed.data.path)}`);
    fileUrl.searchParams.set("ref", parsed.data.branch);
    const currentResponse = await fetch(fileUrl, {
      headers: {
        Accept: "application/vnd.github+json",
        Authorization: ["Bearer", token].join(" "),
        "X-GitHub-Api-Version": "2022-11-28",
      },
      cache: "no-store",
      signal: AbortSignal.timeout(DELAI_REQUETE_MS),
    });
    let currentSha: string | null = null;
    if (currentResponse.ok) {
      const current = await currentResponse.json() as GitHubEntry;
      if (current.type !== "file" || current.path !== parsed.data.path || typeof current.sha !== "string") {
        return NextResponse.json({ error: "La cible n’est pas un fichier régulier." }, { status: 409 });
      }
      currentSha = current.sha;
    } else if (currentResponse.status !== 404) {
      throw new Error(`GitHub status ${currentResponse.status}`);
    } else {
      await currentResponse.body?.cancel();
    }
    if (currentSha !== parsed.data.sha) {
      return NextResponse.json({
        error: "Le fichier a changé dans GitHub depuis son chargement. Rechargez-le avant de réessayer.",
      }, { status: 409 });
    }

    const saved = await githubJson<{ content?: { sha?: unknown } | null; commit?: { sha?: unknown } | null }>(
      new URL(`${depot.base}/contents/${apiPath(parsed.data.path)}`),
      token,
      {
        method: "PUT",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          message: parsed.data.message,
          content: contenu.toString("base64"),
          branch: parsed.data.branch,
          ...(currentSha ? { sha: currentSha } : {}),
        }),
      },
    );
    const commitSha = typeof saved.commit?.sha === "string" ? saved.commit.sha : null;
    await journaliserAction(getAdminClient(), authorization.email, {
      action: "fichier_developpement_modifie",
      cible: "sites",
      cible_id: params.data.siteId,
      avant: { branche: parsed.data.branch, chemin: parsed.data.path, sha: currentSha },
      apres: { branche: parsed.data.branch, chemin: parsed.data.path, sha: commitSha },
      detail: { message: parsed.data.message },
    });
    return NextResponse.json({
      branch: parsed.data.branch,
      path: parsed.data.path,
      sha: commitSha,
      file_sha: typeof saved.content?.sha === "string" ? saved.content.sha : null,
      commit_url: commitSha
        ? `https://github.com/${encodeURIComponent(depot.owner)}/${encodeURIComponent(depot.repo)}/commit/${encodeURIComponent(commitSha)}`
        : null,
    }, { status: 200, headers: { "Cache-Control": "no-store, private" } });
  } catch (error) {
    console.error("[mgs-code] Écriture de fichier GitHub impossible.", error);
    return NextResponse.json({ error: "Le commit de développement n’a pas pu être créé." }, { status: 502 });
  }
}
