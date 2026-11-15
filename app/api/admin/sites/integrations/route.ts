import { NextResponse } from "next/server";
import { z } from "zod";

import { jetonsSite } from "@/lib/comptes-fournisseurs";
import { agregerCi } from "@/lib/github-ci";
import { roleAutorisePermission } from "@/lib/permissions-administration";
import { requirePlatformPermission } from "@/lib/platform-admin-auth";
import { getAdminClient } from "@/lib/supabase-admin";

const parametres = z.object({
  site_id: z.string().uuid(),
  deployments_until: z.coerce.number().int().positive().safe().optional(),
});
const DEPLOIS_MAX = 100;
const BRANCHES_MAX = 100;
const PULLS_MAX = 10;
const PULL_REQUESTS_MAX = 100;
const DELAI_REQUETE_MS = 8_000;

type GitHubRepository = {
  default_branch?: unknown;
  html_url?: unknown;
};

type GitHubBranch = {
  name?: unknown;
  commit?: { sha?: unknown } | null;
};

type GitHubPullRequest = {
  number?: unknown;
  title?: unknown;
  html_url?: unknown;
  draft?: unknown;
  head?: { ref?: unknown; sha?: unknown } | null;
  base?: { ref?: unknown } | null;
};

type GitHubCommit = {
  sha?: unknown;
  html_url?: unknown;
  commit?: { message?: unknown; author?: { date?: unknown } | null } | null;
};

type VercelDeployment = {
  uid?: unknown;
  url?: unknown;
  state?: unknown;
  readyState?: unknown;
  target?: unknown;
  createdAt?: unknown;
  meta?: { githubCommitSha?: unknown; githubCommitRef?: unknown } | null;
};

type VercelDeploymentsResult = {
  deployments?: VercelDeployment[];
  pagination?: { next?: unknown };
};

async function githubJson<T>(path: string, token: string): Promise<T> {
  const response = await fetch(`https://api.github.com${path}`, {
    headers: {
      Accept: "application/vnd.github+json",
      Authorization: `Bearer ${token}`,
      "X-GitHub-Api-Version": "2022-11-28",
    },
    cache: "no-store",
    signal: AbortSignal.timeout(DELAI_REQUETE_MS),
  });
  if (!response.ok) throw new Error(`GitHub status ${response.status}`);
  return await response.json() as T;
}

async function vercelJson<T>(url: URL, token: string): Promise<T> {
  const response = await fetch(url, {
    headers: { Authorization: `Bearer ${token}` },
    cache: "no-store",
    signal: AbortSignal.timeout(DELAI_REQUETE_MS),
  });
  if (!response.ok) throw new Error(`Vercel status ${response.status}`);
  return await response.json() as T;
}

function repoParts(value: string): { owner: string; repo: string } | null {
  const morceaux = value.split("/");
  if (
    morceaux.length !== 2 ||
    !morceaux.every((morceau) => /^[A-Za-z0-9_.-]+$/.test(morceau))
  ) return null;
  return { owner: morceaux[0], repo: morceaux[1] };
}

function urlGitHub(valeur: unknown, owner: string, repo: string, numero: number): string {
  if (typeof valeur === "string") {
    try {
      const url = new URL(valeur);
      if (url.protocol === "https:" && url.hostname === "github.com") return url.toString();
    } catch {
      // Le lien fourni par l'API reste non fiable; construire un lien sur ci-dessous.
    }
  }
  return `https://github.com/${encodeURIComponent(owner)}/${encodeURIComponent(repo)}/pull/${numero}`;
}

function urlCommitGitHub(valeur: unknown, owner: string, repo: string, sha: string): string {
  if (typeof valeur === "string") {
    try {
      const url = new URL(valeur);
      if (url.protocol === "https:" && url.hostname === "github.com") return url.toString();
    } catch {
      // Le lien fourni par l'API reste non fiable; construire un lien sur ci-dessous.
    }
  }
  return `https://github.com/${encodeURIComponent(owner)}/${encodeURIComponent(repo)}/commit/${encodeURIComponent(sha)}`;
}

function urlDeploiement(valeur: string): string | null {
  try {
    const url = new URL(`https://${valeur}`);
    if (
      url.protocol !== "https:" ||
      url.username ||
      url.password ||
      (url.hostname !== "vercel.app" && !url.hostname.endsWith(".vercel.app"))
    ) return null;
    return url.toString();
  } catch {
    return null;
  }
}

export async function GET(request: Request) {
  const authorization = await requirePlatformPermission(request, "development.view");
  if ("response" in authorization) return authorization.response;
  if (
    !roleAutorisePermission(authorization.role, "github.view") ||
    !roleAutorisePermission(authorization.role, "vercel.view")
  ) {
    return NextResponse.json({ error: "Accès GitHub/Vercel refusé." }, { status: 403 });
  }

  const parsed = parametres.safeParse({
    site_id: new URL(request.url).searchParams.get("site_id"),
    deployments_until: new URL(request.url).searchParams.get("deployments_until") ?? undefined,
  });
  if (!parsed.success) {
    return NextResponse.json({ error: "Identifiant de site invalide." }, { status: 400 });
  }

  const admin = getAdminClient();
  const { data: site, error: erreurSite } = await admin
    .from("sites")
    .select("id,name,github_repository,vercel_project_id,deployment_status,url")
    .eq("id", parsed.data.site_id)
    .maybeSingle();
  if (erreurSite) {
    console.error("[mgs-integrations] Lecture du site impossible.", erreurSite.message);
    return NextResponse.json({ error: "Les intégrations du site sont indisponibles." }, { status: 503 });
  }
  if (!site) return NextResponse.json({ error: "Site introuvable." }, { status: 404 });

  // Un site cree sur le compte personnel d'un administrateur se lit avec les
  // jetons de ce compte, jamais avec ceux de la plateforme.
  const jetons = await jetonsSite(site.id);
  const config = {
    githubToken: jetons.githubToken,
    githubOwner: process.env.MGS_GITHUB_OWNER?.trim(),
    vercelToken: jetons.vercelToken,
    vercelTeamId: jetons.vercelTeamId,
  };
  const repository = typeof site.github_repository === "string"
    ? repoParts(site.github_repository)
    : null;
  const github = { configured: Boolean(config.githubToken), repository: null as null | {
    name: string;
    url: string;
    default_branch: string | null;
    branches: { name: string; commit: string | null }[];
    commits: { sha: string; message: string; url: string; committed_at: string | null }[];
    pull_requests: {
      number: number;
      title: string;
      url: string;
      draft: boolean;
      head_branch: string;
      base_branch: string;
      head_sha: string | null;
      ci: "reussie" | "en_cours" | "echec" | "aucune" | null;
    }[];
  }, repository_configured: Boolean(repository), error: null as string | null };
  const vercel = { configured: Boolean(config.vercelToken), project_id: site.vercel_project_id, deployments: [] as {
    id: string;
    url: string | null;
    status: string;
    target: string | null;
    created_at: number | null;
    commit: string | null;
    branch: string | null;
  }[], pagination: { next: null as number | null }, error: null as string | null, history: [] as {
    event_id: string;
    event_type: string;
    deployment_id: string;
    status: string;
    target: string | null;
    created_at: string;
  }[], history_error: null as string | null };

  // Tous les sites partagent le projet Supabase de la plateforme. La fiche ne
  // presente donc pas un projet par site, mais l'etat du projet commun et les
  // compteurs reellement rattaches a ce site.
  const supabaseUrl = process.env.NEXT_PUBLIC_SUPABASE_URL?.trim() || null;
  const supabaseRef = (() => {
    if (!supabaseUrl) return null;
    try {
      const correspondance = /^([a-z0-9-]+)\.supabase\.co$/i.exec(new URL(supabaseUrl).hostname);
      return correspondance ? correspondance[1] : null;
    } catch {
      return null;
    }
  })();
  const supabase = {
    configured: Boolean(supabaseUrl && process.env.SUPABASE_SERVICE_ROLE_KEY?.trim()),
    shared: true,
    project: supabaseUrl ? { url: supabaseUrl, ref: supabaseRef } : null,
    latency_ms: null as number | null,
    error: null as string | null,
    counts: null as null | {
      tickets: number | null;
      requests: number | null;
      leads: number | null;
      deployments: number | null;
      credentials: number | null;
    },
  };

  const requests: Promise<void>[] = [];
  if (parsed.data.deployments_until === undefined) requests.push((async () => {
    if (!supabase.configured) {
      supabase.error = "Le projet Supabase partagé n’est pas configuré côté serveur.";
      return;
    }
    const debut = Date.now();
    try {
      const [tickets, demandes, prospects, deploiements, identifiants] = await Promise.all([
        admin.from("tickets").select("id", { count: "exact", head: true }).eq("site_id", site.id),
        admin.from("agency_requests").select("id", { count: "exact", head: true }).eq("site_id", site.id),
        admin.from("leads").select("id", { count: "exact", head: true }).eq("site_id", site.id),
        admin.from("vercel_deployment_events").select("event_id", { count: "exact", head: true }).eq("site_id", site.id),
        admin.from("site_credentials").select("id", { count: "exact", head: true }).eq("site_id", site.id).is("revoked_at", null),
      ]);
      const erreurs = [tickets.error, demandes.error, prospects.error, deploiements.error, identifiants.error]
        .filter(Boolean);
      if (erreurs.length > 0) {
        console.error(
          "[mgs-integrations] Compteurs Supabase partiellement indisponibles.",
          erreurs.map((erreur) => erreur?.code).join(","),
        );
        supabase.error = "Certains compteurs Supabase sont indisponibles.";
      }
      supabase.counts = {
        tickets: tickets.count ?? null,
        requests: demandes.count ?? null,
        leads: prospects.count ?? null,
        deployments: deploiements.count ?? null,
        credentials: identifiants.count ?? null,
      };
      supabase.latency_ms = Date.now() - debut;
    } catch (error) {
      console.error("[mgs-integrations] Lecture Supabase impossible.", error);
      supabase.error = "Supabase ne peut pas fournir l’état de ce site.";
    }
  })());
  if (parsed.data.deployments_until === undefined) requests.push((async () => {
    try {
      const { data, error } = await admin
        .from("vercel_deployment_events")
        .select("event_id,event_type,deployment_id,status,target,created_at")
        .eq("site_id", site.id)
        .order("created_at", { ascending: false })
        .limit(20);
      if (error) {
        console.error("[mgs-integrations] Lecture de l'historique Vercel impossible.", error.code);
        vercel.history_error = "L’historique Vercel n’est pas disponible.";
        return;
      }
      vercel.history = data.map((event) => ({
        event_id: event.event_id,
        event_type: event.event_type,
        deployment_id: event.deployment_id,
        status: event.status,
        target: event.target,
        created_at: event.created_at,
      }));
    } catch (error) {
      console.error("[mgs-integrations] Lecture de l'historique Vercel impossible.", error);
      vercel.history_error = "L’historique Vercel n’est pas disponible.";
    }
  })());
  if (!repository) {
    github.error = "Aucun dépôt GitHub valide n’est associé à ce site.";
  } else if (!config.githubToken) {
    github.error = jetons.erreur ?? "L’intégration GitHub n’est pas configurée côté serveur.";
  } else {
    if (parsed.data.deployments_until === undefined) requests.push((async () => {
      try {
        const base = `/repos/${encodeURIComponent(repository.owner)}/${encodeURIComponent(repository.repo)}`;
        const [repo, branches, pulls, commits] = await Promise.all([
          githubJson<GitHubRepository>(base, config.githubToken!),
          githubJson<GitHubBranch[]>(`${base}/branches?per_page=${BRANCHES_MAX}`, config.githubToken!),
          githubJson<GitHubPullRequest[]>(`${base}/pulls?state=open&per_page=${PULL_REQUESTS_MAX}`, config.githubToken!),
          githubJson<GitHubCommit[]>(`${base}/commits?per_page=${PULLS_MAX}`, config.githubToken!),
        ]);
        const defaultBranch = typeof repo.default_branch === "string" ? repo.default_branch : null;
        github.repository = {
          name: site.github_repository,
          url: `https://github.com/${site.github_repository}`,
          default_branch: defaultBranch,
          branches: Array.isArray(branches) ? branches.flatMap((branch) =>
            typeof branch.name === "string"
              ? [{ name: branch.name, commit: typeof branch.commit?.sha === "string" ? branch.commit.sha.slice(0, 12) : null }]
              : [],
          ) : [],
          commits: Array.isArray(commits) ? commits.flatMap((commit) => {
            if (typeof commit.sha !== "string") return [];
            const message = typeof commit.commit?.message === "string"
              ? commit.commit.message.split("\n", 1)[0].slice(0, 300)
              : "(message indisponible)";
            const committedAt = typeof commit.commit?.author?.date === "string" &&
              Number.isFinite(Date.parse(commit.commit.author.date))
              ? new Date(commit.commit.author.date).toISOString()
              : null;
            return [{
              sha: commit.sha.slice(0, 12),
              message,
              url: urlCommitGitHub(commit.html_url, repository.owner, repository.repo, commit.sha),
              committed_at: committedAt,
            }];
          }) : [],
          pull_requests: Array.isArray(pulls) ? pulls.flatMap((pull) =>
            typeof pull.number === "number" && typeof pull.title === "string"
              ? [{
                  number: pull.number,
                  title: pull.title,
                  url: urlGitHub(pull.html_url, repository.owner, repository.repo, pull.number),
                  draft: pull.draft === true,
                  head_branch: typeof pull.head?.ref === "string" ? pull.head.ref : "",
                  base_branch: typeof pull.base?.ref === "string" ? pull.base.ref : "",
                  head_sha: typeof pull.head?.sha === "string" && /^[a-f0-9]{40}$/i.test(pull.head.sha)
                    ? pull.head.sha
                    : null,
                  ci: null,
                }]
              : [],
          ) : [],
        };

        /**
         * Etat CI des PR ouvertes : check-runs + verification combinee des
         * commit statuses. Informatif, jamais bloquant : une erreur GitHub
         * sur cette etape laisse `ci: null` sans faire echouer la lecture
         * des integrations. Borne a 5 PR pour limiter les appels.
         */
        const prsPourCi = github.repository.pull_requests
          .filter((pull) => pull.head_sha !== null)
          .slice(0, 5);
        if (prsPourCi.length > 0) {
          const ciParSha = new Map<string, "reussie" | "en_cours" | "echec" | "aucune" | null>();
          const resultats = await Promise.all(prsPourCi.map(async (pull) => {
            try {
              const [checks, combined] = await Promise.all([
                githubJson<{ check_runs?: { status?: unknown; conclusion?: unknown }[] }>(
                  `${base}/commits/${pull.head_sha}/check-runs?per_page=50`,
                  config.githubToken!,
                ),
                githubJson<{ statuses?: { state?: unknown }[] }>(
                  `${base}/commits/${pull.head_sha}/status`,
                  config.githubToken!,
                ),
              ]);
              const etat = agregerCi(
                Array.isArray(checks.check_runs) ? checks.check_runs : [],
                Array.isArray(combined.statuses) ? combined.statuses : [],
              );
              return [pull.head_sha as string, etat as "reussie" | "en_cours" | "echec" | "aucune"] as const;
            } catch {
              return [pull.head_sha as string, null] as const;
            }
          }));
          for (const [sha, etat] of resultats) ciParSha.set(sha, etat);
          github.repository.pull_requests = github.repository.pull_requests.map((pull) => ({
            ...pull,
            ci: pull.head_sha ? ciParSha.get(pull.head_sha) ?? null : null,
          }));
        }
      } catch (error) {
        console.error("[mgs-integrations] Lecture GitHub impossible.", error);
        github.error = "GitHub ne peut pas fournir l’état de ce dépôt.";
      }
    })());
  }

  if (!site.vercel_project_id) {
    vercel.error = "Aucun projet Vercel n’est associé à ce site.";
  } else if (!config.vercelToken) {
    vercel.error = jetons.erreur ?? "L’intégration Vercel n’est pas configurée côté serveur.";
  } else {
    requests.push((async () => {
      try {
        const url = new URL("https://api.vercel.com/v7/deployments");
        url.searchParams.set("projectId", site.vercel_project_id);
        url.searchParams.set("limit", String(DEPLOIS_MAX));
        if (parsed.data.deployments_until !== undefined) {
          url.searchParams.set("until", String(parsed.data.deployments_until));
        }
        if (config.vercelTeamId) url.searchParams.set("teamId", config.vercelTeamId);
        const resultat = await vercelJson<VercelDeploymentsResult>(url, config.vercelToken!);
        vercel.deployments = Array.isArray(resultat.deployments)
          ? resultat.deployments.flatMap((deployment) => {
              if (typeof deployment.uid !== "string") return [];
              return [{
                id: deployment.uid,
                url: typeof deployment.url === "string" ? urlDeploiement(deployment.url) : null,
                status: typeof deployment.readyState === "string"
                  ? deployment.readyState
                  : typeof deployment.state === "string" ? deployment.state : "UNKNOWN",
                target: typeof deployment.target === "string" ? deployment.target : null,
                created_at: typeof deployment.createdAt === "number" ? deployment.createdAt : null,
                commit: typeof deployment.meta?.githubCommitSha === "string"
                  ? deployment.meta.githubCommitSha.slice(0, 12)
                  : null,
                branch: typeof deployment.meta?.githubCommitRef === "string"
                  ? deployment.meta.githubCommitRef
                  : null,
              }];
            })
          : [];
        const curseurSuivant = resultat.pagination?.next;
        vercel.pagination.next = typeof curseurSuivant === "number" &&
            Number.isSafeInteger(curseurSuivant) && curseurSuivant > 0 &&
            (parsed.data.deployments_until === undefined || curseurSuivant < parsed.data.deployments_until)
          ? curseurSuivant
          : null;
      } catch (error) {
        console.error("[mgs-integrations] Lecture Vercel impossible.", error);
        vercel.error = "Vercel ne peut pas fournir l’état des déploiements.";
      }
    })());
  }

  await Promise.all(requests);
  if (parsed.data.deployments_until !== undefined) {
    return NextResponse.json(
      { vercel },
      { headers: { "Cache-Control": "no-store, private" } },
    );
  }
  const indisponibles = [github.error, vercel.error].filter(Boolean);
  // Un site sans depot ni projet Vercel reste lisible pour ses compteurs
  // Supabase : la panne des deux integrations ne doit pas masquer le projet
  // partage. Le 503 n'est donc rendu que si Supabase est lui aussi absent.
  const statut = indisponibles.length === 2 && !supabase.configured ? 503 : 200;
  const editionSource = roleAutorisePermission(authorization.role, "development.edit") &&
    roleAutorisePermission(authorization.role, "github.manage");
  const deploiementProduction = roleAutorisePermission(authorization.role, "production.deploy");
  return NextResponse.json(
    {
      site: { id: site.id, name: site.name, url: site.url, deployment_status: site.deployment_status },
      github,
      vercel,
      supabase,
      limitations: {
        source_editing: editionSource,
        terminal: false,
        production_deploy: deploiementProduction,
        message: editionSource
          ? deploiementProduction
            ? "Les modifications partent sur une branche MGS. Une pull request propre peut être fusionnée par un rôle autorisé après confirmation renforcée."
            : "Les modifications partent sur une branche de développement MGS ; seule une pull request peut proposer la mise en production."
          : "Cette vue est en lecture seule avec votre rôle. Le code s’exécute dans GitHub/Vercel, jamais sur le serveur MGS.",
      },
      // Ou vit le site : `null` pour la plateforme, sinon le compte personnel
      // (login et proprietaire, jamais le jeton).
      hebergement: {
        github: jetons.compteGithub
          ? { login: jetons.compteGithub.account_login, admin_email: jetons.compteGithub.admin_email }
          : null,
        vercel: jetons.compteVercel
          ? { login: jetons.compteVercel.team_slug ?? jetons.compteVercel.account_login, admin_email: jetons.compteVercel.admin_email }
          : null,
      },
    },
    {
      status: statut,
      headers: { "Cache-Control": "no-store, private" },
    },
  );
}
