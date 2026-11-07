import { NextResponse } from "next/server";
import { z } from "zod";

import { jetonCompte } from "@/lib/comptes-fournisseurs";
import { verifierLimiteFournisseur } from "@/lib/admin-provider-rate-limit";
import { roleAutorisePermission } from "@/lib/permissions-administration";
import { requirePlatformPermission } from "@/lib/platform-admin-auth";

const parametres = z.object({
  repository: z.string().trim().min(3).max(201).regex(/^[A-Za-z0-9_.-]+\/[A-Za-z0-9_.-]+$/),
  compte_id: z.string().uuid().optional(),
});

const LIMITE_REPONSE = 1_048_576;
const DELAI_REQUETE_MS = 8_000;

type GitHubRepository = {
  full_name?: unknown;
  description?: unknown;
  default_branch?: unknown;
  visibility?: unknown;
  archived?: unknown;
  pushed_at?: unknown;
};

type GitHubBranch = { name?: unknown; commit?: { sha?: unknown } | null };
type GitHubPull = {
  number?: unknown;
  title?: unknown;
  body?: unknown;
  state?: unknown;
  draft?: unknown;
  merged_at?: unknown;
  updated_at?: unknown;
  comments?: unknown;
  commits?: unknown;
  additions?: unknown;
  deletions?: unknown;
  changed_files?: unknown;
  head?: { ref?: unknown; sha?: unknown } | null;
  base?: { ref?: unknown } | null;
  labels?: Array<{ name?: unknown }> | null;
  user?: { login?: unknown } | null;
  pull_request?: unknown;
};
type GitHubIssue = {
  number?: unknown;
  title?: unknown;
  body?: unknown;
  state?: unknown;
  updated_at?: unknown;
  comments?: unknown;
  labels?: Array<{ name?: unknown }> | null;
  user?: { login?: unknown } | null;
  pull_request?: unknown;
};
type GitHubCommit = {
  sha?: unknown;
  commit?: {
    message?: unknown;
    author?: { name?: unknown; date?: unknown } | null;
  } | null;
};

async function lireJsonLimite(response: Response): Promise<unknown | null> {
  const annonce = Number(response.headers.get("content-length"));
  if (Number.isFinite(annonce) && annonce > LIMITE_REPONSE) {
    await response.body?.cancel();
    return null;
  }
  const lecteur = response.body?.getReader();
  if (!lecteur) return null;
  const morceaux: Uint8Array[] = [];
  let taille = 0;
  try {
    while (true) {
      const { done, value } = await lecteur.read();
      if (done) break;
      taille += value.byteLength;
      if (taille > LIMITE_REPONSE) {
        await lecteur.cancel();
        return null;
      }
      morceaux.push(value);
    }
    return JSON.parse(
      new TextDecoder("utf-8", { fatal: true }).decode(
        Buffer.concat(morceaux.map((morceau) => Buffer.from(morceau))),
      ),
    ) as unknown;
  } catch {
    await lecteur.cancel().catch(() => undefined);
    return null;
  }
}

/**
 * GitHub repond 404 a `/repos/<owner>/<repo>/` : la barre finale fait partie
 * du chemin. La fiche du depot (endpoint vide) n'en porte donc pas, sinon
 * chaque depot s'affichait « introuvable ou inaccessible ».
 */
function urlApiGitHub(owner: string, repo: string, endpoint: string): URL {
  const base = `https://api.github.com/repos/${encodeURIComponent(owner)}/${encodeURIComponent(repo)}`;
  return new URL(endpoint ? `${base}/${endpoint}` : base);
}

async function demanderGitHub(url: URL, token: string): Promise<Response> {
  return fetch(url, {
    headers: {
      Accept: "application/vnd.github+json",
      Authorization: "Bearer " + token,
      "X-GitHub-Api-Version": "2022-11-28",
    },
    cache: "no-store",
    signal: AbortSignal.timeout(DELAI_REQUETE_MS),
  });
}

function texte(valeur: unknown, maximum: number): string | null {
  return typeof valeur === "string" ? valeur.slice(0, maximum) : null;
}

function nombreEntier(valeur: unknown): number | null {
  return typeof valeur === "number" && Number.isSafeInteger(valeur) ? valeur : null;
}

function dateIso(valeur: unknown): string | null {
  if (typeof valeur !== "string" || !Number.isFinite(Date.parse(valeur))) return null;
  return new Date(valeur).toISOString();
}

async function lireListe<T>(
  owner: string,
  repo: string,
  endpoint: string,
  token: string,
): Promise<T[]> {
  const url = urlApiGitHub(owner, repo, endpoint);
  url.searchParams.set("per_page", "50");
  const response = await demanderGitHub(url, token);
  if (!response.ok) {
    await response.body?.cancel();
    throw new Error(`GitHub ne peut pas lire ${endpoint.split("?")[0]} (HTTP ${response.status}).`);
  }
  const payload = await lireJsonLimite(response);
  if (!Array.isArray(payload)) throw new Error(`La réponse GitHub pour ${endpoint.split("?")[0]} est invalide.`);
  return payload as T[];
}

async function listePartielle<T>(
  owner: string,
  repo: string,
  endpoint: string,
  token: string,
) {
  try {
    return { items: await lireListe<T>(owner, repo, endpoint, token), error: null };
  } catch (error) {
    console.error("[mgs-development-github-repository] Lecture partielle impossible.", error);
    return {
      items: [] as T[],
      error: error instanceof Error ? error.message : "Cette liste GitHub est indisponible.",
    };
  }
}

export async function GET(request: Request) {
  const authorization = await requirePlatformPermission(request, "development.view");
  if ("response" in authorization) return authorization.response;
  if (!roleAutorisePermission(authorization.role, "github.view")) {
    return NextResponse.json({ error: "Accès aux dépôts GitHub refusé." }, { status: 403 });
  }

  const recherche = new URL(request.url).searchParams;
  const parsed = parametres.safeParse({
    repository: recherche.get("repository"),
    compte_id: recherche.get("compte_id") ?? undefined,
  });
  if (!parsed.success) {
    return NextResponse.json({ error: "Identifiant de dépôt GitHub invalide." }, { status: 400 });
  }
  const limite = await verifierLimiteFournisseur(
    "provider_repository",
    request,
    authorization.email,
  );
  if (limite) return limite;

  // Sans compte : jeton de la plateforme. Avec compte : jeton personnel de
  // son proprietaire, servi uniquement a lui ou s'il l'a partage.
  let token = process.env.MGS_GITHUB_TOKEN?.trim();
  if (parsed.data.compte_id) {
    const compte = await jetonCompte(parsed.data.compte_id, authorization.email, "github");
    if ("erreur" in compte) return NextResponse.json({ error: compte.erreur }, { status: compte.status });
    token = compte.token;
  }
  if (!token) {
    return NextResponse.json({ error: "Le jeton GitHub n’est pas configuré côté serveur." }, { status: 503 });
  }
  const [owner, repo] = parsed.data.repository.split("/");

  try {
    const repositoryResponse = await demanderGitHub(urlApiGitHub(owner, repo, ""), token);
    if (repositoryResponse.status === 404) {
      await repositoryResponse.body?.cancel();
      return NextResponse.json({ error: "Dépôt introuvable ou inaccessible." }, { status: 404 });
    }
    if (!repositoryResponse.ok) {
      await repositoryResponse.body?.cancel();
      console.error("[mgs-development-github-repository] GitHub refuse le dépôt.", repositoryResponse.status);
      return NextResponse.json({ error: "Le dépôt GitHub ne peut pas être vérifié." }, { status: 502 });
    }
    const repository = await lireJsonLimite(repositoryResponse) as GitHubRepository | null;
    if (
      typeof repository?.full_name !== "string" ||
      repository.full_name.toLowerCase() !== parsed.data.repository.toLowerCase()
    ) {
      return NextResponse.json({ error: "GitHub a renvoyé un dépôt différent de celui demandé." }, { status: 502 });
    }

    const [branches, pulls, issues, commits] = await Promise.all([
      listePartielle<GitHubBranch>(owner, repo, "branches", token),
      listePartielle<GitHubPull>(owner, repo, "pulls?state=all&sort=updated&direction=desc", token),
      listePartielle<GitHubIssue>(owner, repo, "issues?state=all&sort=updated&direction=desc", token),
      listePartielle<GitHubCommit>(owner, repo, "commits", token),
    ]);

    return NextResponse.json(
      {
        repository: {
          full_name: repository.full_name,
          description: texte(repository.description, 2_000),
          default_branch: texte(repository.default_branch, 255),
          visibility: repository.visibility === "private" ? "private" : "public",
          archived: repository.archived === true,
          pushed_at: dateIso(repository.pushed_at),
        },
        branches: {
          items: branches.items.flatMap((item) =>
            typeof item?.name === "string"
              ? [{
                  name: item.name.slice(0, 255),
                  commit: texte(item.commit?.sha, 64),
                }]
              : [],
          ),
          error: branches.error,
        },
        pull_requests: {
          items: pulls.items.flatMap((item) => {
            const number = nombreEntier(item?.number);
            if (number === null || typeof item.title !== "string") return [];
            return [{
              number,
              title: item.title.slice(0, 500),
              body: texte(item.body, 12_000),
              state: item.merged_at ? "merged" : item.state === "closed" ? "closed" : "open",
              draft: item.draft === true,
              updated_at: dateIso(item.updated_at),
              author: texte(item.user?.login, 100),
              head_branch: texte(item.head?.ref, 255),
              base_branch: texte(item.base?.ref, 255),
              head_sha: texte(item.head?.sha, 64),
              comments: nombreEntier(item.comments),
              commits: nombreEntier(item.commits),
              additions: nombreEntier(item.additions),
              deletions: nombreEntier(item.deletions),
              changed_files: nombreEntier(item.changed_files),
              labels: Array.isArray(item.labels)
                ? item.labels.flatMap((label) => typeof label.name === "string" ? [label.name.slice(0, 100)] : []).slice(0, 20)
                : [],
            }];
          }),
          error: pulls.error,
        },
        issues: {
          items: issues.items.flatMap((item) => {
            const number = nombreEntier(item?.number);
            if (number === null || typeof item.title !== "string" || item.pull_request) return [];
            return [{
              number,
              title: item.title.slice(0, 500),
              body: texte(item.body, 12_000),
              state: item.state === "closed" ? "closed" : "open",
              updated_at: dateIso(item.updated_at),
              author: texte(item.user?.login, 100),
              comments: nombreEntier(item.comments),
              labels: Array.isArray(item.labels)
                ? item.labels.flatMap((label) => typeof label.name === "string" ? [label.name.slice(0, 100)] : []).slice(0, 20)
                : [],
            }];
          }),
          error: issues.error,
        },
        commits: {
          items: commits.items.flatMap((item) => {
            const sha = texte(item?.sha, 64);
            if (!sha) return [];
            return [{
              sha,
              message: texte(item.commit?.message, 2_000),
              author: texte(item.commit?.author?.name, 100),
              committed_at: dateIso(item.commit?.author?.date),
            }];
          }),
          error: commits.error,
        },
      },
      { headers: { "Cache-Control": "no-store, private" } },
    );
  } catch (error) {
    console.error("[mgs-development-github-repository] Lecture impossible.", error);
    return NextResponse.json({ error: "GitHub est momentanément indisponible pour ce dépôt." }, { status: 503 });
  }
}
