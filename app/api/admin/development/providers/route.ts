import { NextResponse } from "next/server";
import { z } from "zod";

import { jetonCompte, type CompteFournisseurPublic } from "@/lib/comptes-fournisseurs";
import { verifierLimiteFournisseur } from "@/lib/admin-provider-rate-limit";
import { roleAutorisePermission } from "@/lib/permissions-administration";
import { requirePlatformPermission } from "@/lib/platform-admin-auth";
import { getAdminClient } from "@/lib/supabase-admin";

const parametres = z.object({
  provider: z.enum(["all", "github", "vercel"]).default("all"),
  github_page: z.coerce.number().int().min(1).max(100_000).default(1),
  vercel_from: z.string().trim().min(1).max(256).optional(),
  // Le compte ouvre tous ses dépôts uniquement pendant le parcours d'ajout.
  inclure_non_lies: z.literal("true").optional(),
  // Un seul fournisseur par appel lorsque le compte est personnel.
  compte_id: z.string().uuid().optional(),
})
  .refine((valeur) => !valeur.compte_id || valeur.provider !== "all")
  .refine(
    (valeur) => !valeur.inclure_non_lies || (Boolean(valeur.compte_id) && valeur.provider === "github"),
    { message: "Seul le sélecteur GitHub peut charger les dépôts non rattachés." },
  );

const PAGE_SIZE = 100;
const RESPONSE_LIMIT = 2 * 1024 * 1024;
const REQUEST_TIMEOUT_MS = 8_000;

type GitHubRepository = {
  id?: unknown;
  name?: unknown;
  full_name?: unknown;
  private?: unknown;
  archived?: unknown;
  default_branch?: unknown;
  pushed_at?: unknown;
};

type VercelProject = {
  id?: unknown;
  name?: unknown;
  framework?: unknown;
  updatedAt?: unknown;
  link?: { type?: unknown; org?: unknown; repo?: unknown } | null;
};

async function jsonLimite(response: Response): Promise<unknown | null> {
  const annonce = Number(response.headers.get("content-length"));
  if (Number.isFinite(annonce) && annonce > RESPONSE_LIMIT) {
    await response.body?.cancel();
    return null;
  }

  const lecteur = response.body?.getReader();
  if (!lecteur) return null;
  const decodeur = new TextDecoder("utf-8", { fatal: true });
  let contenu = "";
  let taille = 0;
  try {
    while (true) {
      const { done, value } = await lecteur.read();
      if (done) break;
      taille += value.byteLength;
      if (taille > RESPONSE_LIMIT) {
        await lecteur.cancel();
        return null;
      }
      contenu += decodeur.decode(value, { stream: true });
    }
    contenu += decodeur.decode();
    return JSON.parse(contenu) as unknown;
  } catch {
    await lecteur.cancel().catch(() => undefined);
    return null;
  }
}

function lienSuivantGitHub(header: string | null): number | null {
  if (!header) return null;
  for (const correspondance of header.matchAll(/<([^>]+)>;\s*rel="([^"]+)"/g)) {
    if (correspondance[2] !== "next") continue;
    try {
      const url = new URL(correspondance[1]);
      const page = Number(url.searchParams.get("page"));
      if (
        url.origin === "https://api.github.com" &&
        url.pathname === "/user/repos" &&
        Number.isSafeInteger(page) &&
        page > 0
      ) return page;
    } catch {
      return null;
    }
  }
  return null;
}

function depotGitHub(valeur: GitHubRepository): {
  id: number;
  name: string;
  full_name: string;
  url: string;
  private: boolean;
  archived: boolean;
  default_branch: string | null;
  pushed_at: string | null;
  site_associe: boolean;
} | null {
  if (
    typeof valeur.id !== "number" ||
    !Number.isSafeInteger(valeur.id) ||
    typeof valeur.name !== "string" ||
    typeof valeur.full_name !== "string" ||
    !/^[A-Za-z0-9_.-]+\/[A-Za-z0-9_.-]+$/.test(valeur.full_name)
  ) return null;
  const pushedAt = typeof valeur.pushed_at === "string" && Number.isFinite(Date.parse(valeur.pushed_at))
    ? new Date(valeur.pushed_at).toISOString()
    : null;
  return {
    id: valeur.id,
    name: valeur.name.slice(0, 100),
    full_name: valeur.full_name,
    url: `https://github.com/${valeur.full_name}`,
    private: valeur.private === true,
    archived: valeur.archived === true,
    default_branch: typeof valeur.default_branch === "string" ? valeur.default_branch.slice(0, 255) : null,
    pushed_at: pushedAt,
    site_associe: false,
  };
}

function projetVercel(valeur: VercelProject): {
  id: string;
  name: string;
  url: string;
  framework: string | null;
  updated_at: string | null;
  github_repository: string | null;
} | null {
  if (
    typeof valeur.id !== "string" ||
    !/^[A-Za-z0-9_-]{1,200}$/.test(valeur.id) ||
    typeof valeur.name !== "string"
  ) return null;
  const updatedTimestamp = typeof valeur.updatedAt === "number"
    ? valeur.updatedAt
    : typeof valeur.updatedAt === "string" ? Date.parse(valeur.updatedAt) : Number.NaN;
  const updatedAt = Number.isFinite(new Date(updatedTimestamp).getTime())
    ? new Date(updatedTimestamp).toISOString()
    : null;
  const nomDepot = typeof valeur.link?.repo === "string" ? valeur.link.repo : null;
  const organisation = typeof valeur.link?.org === "string" ? valeur.link.org : null;
  const depotComplet = nomDepot && !nomDepot.includes("/") && organisation
    ? `${organisation}/${nomDepot}`
    : nomDepot;
  const repo = valeur.link?.type === "github" &&
      depotComplet &&
      /^[A-Za-z0-9_.-]+\/[A-Za-z0-9_.-]+$/.test(depotComplet)
    ? depotComplet
    : null;
  return {
    id: valeur.id,
    name: valeur.name.slice(0, 100),
    url: `https://vercel.com/dashboard/projects/${encodeURIComponent(valeur.id)}`,
    framework: typeof valeur.framework === "string" ? valeur.framework.slice(0, 80) : null,
    updated_at: updatedAt,
    github_repository: repo,
  };
}

async function lireDepotsAssocies(compteId?: string): Promise<Set<string>> {
  const admin = getAdminClient();
  const depots = new Set<string>();
  for (let debut = 0; ; debut += PAGE_SIZE) {
    let requete = admin
      .from("sites")
      .select("github_repository,compte_github_id")
      .not("github_repository", "is", null);
    if (compteId) requete = requete.eq("compte_github_id", compteId);
    const { data, error } = await requete
      .range(debut, debut + PAGE_SIZE - 1);
    if (error) throw new Error("Les dépôts liés aux sites ne peuvent pas être chargés.");
    for (const ligne of data ?? []) {
      if (typeof ligne.github_repository === "string") {
        depots.add(ligne.github_repository.toLocaleLowerCase("en"));
      }
    }
    if ((data?.length ?? 0) < PAGE_SIZE) break;
  }
  return depots;
}

/**
 * Une page de `/user/repos`. Par défaut, seuls les dépôts associés à un site
 * et au compte sélectionné sont renvoyés. Le sélecteur d'ajout peut demander
 * tous les dépôts accessibles à ce compte.
 */
async function lireGitHub(token: string, page: number, depotsAssocies: Set<string>, filtrer = true) {
  const url = new URL("https://api.github.com/user/repos");
  url.searchParams.set("affiliation", "owner,collaborator,organization_member");
  url.searchParams.set("visibility", "all");
  url.searchParams.set("sort", "pushed");
  url.searchParams.set("direction", "desc");
  url.searchParams.set("per_page", String(PAGE_SIZE));
  url.searchParams.set("page", String(page));

  const response = await fetch(url, {
    headers: {
      Accept: "application/vnd.github+json",
      Authorization: `Bearer ${token}`,
      "X-GitHub-Api-Version": "2022-11-28",
    },
    cache: "no-store",
    signal: AbortSignal.timeout(REQUEST_TIMEOUT_MS),
  });
  if (!response.ok) {
    await response.body?.cancel();
    throw new Error(`GitHub a refusé la liste des dépôts (HTTP ${response.status}).`);
  }
  const contenu = await jsonLimite(response);
  if (!Array.isArray(contenu)) throw new Error("La liste des dépôts GitHub est illisible.");
  return {
    items: contenu.flatMap((item) => {
      if (!item || typeof item !== "object") return [];
      const depot = depotGitHub(item as GitHubRepository);
      if (!depot) return [];
      depot.site_associe = depotsAssocies.has(depot.full_name.toLocaleLowerCase("en"));
      return depot.site_associe || !filtrer ? [depot] : [];
    }),
    next_page: lienSuivantGitHub(response.headers.get("link")),
  };
}

async function lireVercel(token: string, teamId: string | undefined, from?: string) {
  const url = new URL("https://api.vercel.com/v9/projects");
  url.searchParams.set("limit", String(PAGE_SIZE));
  if (teamId) url.searchParams.set("teamId", teamId);
  if (from) url.searchParams.set("from", from);

  const response = await fetch(url, {
    headers: { Authorization: `Bearer ${token}` },
    cache: "no-store",
    signal: AbortSignal.timeout(REQUEST_TIMEOUT_MS),
  });
  if (!response.ok) {
    await response.body?.cancel();
    throw new Error(`Vercel a refusé la liste des projets (HTTP ${response.status}).`);
  }
  const contenu = await jsonLimite(response) as {
    projects?: unknown;
    pagination?: { next?: unknown } | null;
  } | null;
  if (!contenu || !Array.isArray(contenu.projects)) {
    throw new Error("La liste des projets Vercel est illisible.");
  }
  const curseur = contenu.pagination?.next;
  const suite = typeof curseur === "string" && curseur.length <= 256
    ? curseur
    : typeof curseur === "number" && Number.isSafeInteger(curseur) && curseur > 0
      ? String(curseur)
      : null;
  return {
    items: contenu.projects.flatMap((item) => {
      if (!item || typeof item !== "object") return [];
      const projet = projetVercel(item as VercelProject);
      return projet ? [projet] : [];
    }),
    next: suite,
  };
}

export async function GET(request: Request) {
  const authorization = await requirePlatformPermission(request, "development.view");
  if ("response" in authorization) return authorization.response;

  const parsed = parametres.safeParse(Object.fromEntries(new URL(request.url).searchParams));
  if (!parsed.success) {
    return NextResponse.json({ error: "Paramètres de pagination invalides." }, { status: 400 });
  }
  if (
    parsed.data.inclure_non_lies &&
    (
      !roleAutorisePermission(authorization.role, "development.edit") ||
      !roleAutorisePermission(authorization.role, "github.manage")
    )
  ) {
    return NextResponse.json({ error: "Votre rôle ne permet pas de choisir un dépôt à rattacher." }, { status: 403 });
  }

  const githubAutorise = roleAutorisePermission(authorization.role, "github.view");
  const vercelAutorise = roleAutorisePermission(authorization.role, "vercel.view");
  let githubToken = githubAutorise ? process.env.MGS_GITHUB_TOKEN?.trim() : undefined;
  let vercelToken = vercelAutorise ? process.env.MGS_VERCEL_TOKEN?.trim() : undefined;
  let vercelTeamId = process.env.MGS_VERCEL_TEAM_ID?.trim() || undefined;
  let compte: CompteFournisseurPublic | null = null;
  if (parsed.data.compte_id && parsed.data.provider !== "all") {
    const autorise = parsed.data.provider === "github" ? githubAutorise : vercelAutorise;
    if (!autorise) {
      return NextResponse.json({ error: "Votre rôle ne permet pas de consulter ce compte." }, { status: 403 });
    }
    const resultat = await jetonCompte(parsed.data.compte_id, authorization.email, parsed.data.provider);
    if ("erreur" in resultat) return NextResponse.json({ error: resultat.erreur }, { status: resultat.status });
    compte = resultat.compte;
    if (parsed.data.provider === "github") githubToken = resultat.token;
    else {
      vercelToken = resultat.token;
      vercelTeamId = resultat.compte.team_id ?? undefined;
    }
  }
  if (
    (parsed.data.provider !== "vercel" && githubAutorise && githubToken) ||
    (parsed.data.provider !== "github" && vercelAutorise && vercelToken)
  ) {
    const limite = await verifierLimiteFournisseur("provider_inventory", request, authorization.email);
    if (limite) return limite;
  }
  const github = {
    allowed: githubAutorise,
    configured: Boolean(githubToken),
    items: [] as Awaited<ReturnType<typeof lireGitHub>>["items"],
    next_page: null as number | null,
    error: null as string | null,
  };
  const vercel = {
    allowed: vercelAutorise,
    configured: Boolean(vercelToken),
    items: [] as Awaited<ReturnType<typeof lireVercel>>["items"],
    next: null as string | null,
    error: null as string | null,
  };

  await Promise.all([
    (async () => {
      if (parsed.data.provider === "vercel") return;
      if (!githubAutorise) {
        github.error = "Votre rôle ne permet pas de consulter les dépôts GitHub.";
      } else if (!githubToken) {
        github.error = "Le jeton GitHub n’est pas configuré côté serveur.";
      } else {
        try {
          const depotsAssocies = await lireDepotsAssocies(
            parsed.data.inclure_non_lies ? undefined : compte?.id,
          );
          if (parsed.data.inclure_non_lies || depotsAssocies.size > 0) {
            Object.assign(
              github,
              await lireGitHub(
                githubToken,
                parsed.data.github_page,
                depotsAssocies,
                !parsed.data.inclure_non_lies,
              ),
            );
          }
        } catch (error) {
          console.error("[mgs-development-providers] Inventaire GitHub indisponible.", error);
          github.error = error instanceof Error ? error.message : "GitHub est indisponible.";
        }
      }
    })(),
    (async () => {
      if (parsed.data.provider === "github") return;
      if (!vercelAutorise) {
        vercel.error = "Votre rôle ne permet pas de consulter les projets Vercel.";
      } else if (!vercelToken) {
        vercel.error = "Le jeton Vercel n’est pas configuré côté serveur.";
      } else {
        try {
          Object.assign(
            vercel,
            await lireVercel(vercelToken, vercelTeamId, parsed.data.vercel_from),
          );
        } catch (error) {
          console.error("[mgs-development-providers] Inventaire Vercel indisponible.", error);
          vercel.error = error instanceof Error ? error.message : "Vercel est indisponible.";
        }
      }
    })(),
  ]);

  return NextResponse.json(
    { github, vercel, compte },
    { headers: { "Cache-Control": "no-store, private" } },
  );
}
