import { NextResponse } from "next/server";
import { z } from "zod";

import { roleAutorisePermission } from "@/lib/permissions-administration";
import { requirePlatformPermission } from "@/lib/platform-admin-auth";
import { getAdminClient } from "@/lib/supabase-admin";
import {
  consommerLimiteFournisseur,
  reponseLimiteFournisseur,
  reponseLimiteFournisseurIndisponible,
} from "@/lib/admin-provider-rate-limit";
import {
  lireConnexionsFournisseur,
  type IdentifiantsFournisseur,
} from "@/lib/admin-provider-connections";

const parametres = z.object({
  provider: z.enum(["all", "github", "vercel"]).default("all"),
  github_page: z.coerce.number().int().min(1).max(100_000).default(1),
  vercel_from: z.string().trim().min(1).max(256).optional(),
});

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
  connection_id: string | null;
  url: string;
  private: boolean;
  archived: boolean;
  default_branch: string | null;
  pushed_at: string | null;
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
    connection_id: null,
    url: `https://github.com/${valeur.full_name}`,
    private: valeur.private === true,
    archived: valeur.archived === true,
    default_branch: typeof valeur.default_branch === "string" ? valeur.default_branch.slice(0, 255) : null,
    pushed_at: pushedAt,
  };
}

function projetVercel(valeur: VercelProject): {
  id: string;
  name: string;
  connection_id: string | null;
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
    connection_id: null,
    url: `https://vercel.com/dashboard/projects/${encodeURIComponent(valeur.id)}`,
    framework: typeof valeur.framework === "string" ? valeur.framework.slice(0, 80) : null,
    updated_at: updatedAt,
    github_repository: repo,
  };
}

async function lireDepotsAssocies(): Promise<Map<string, {
  connectionIds: Set<string>;
  sansConnexion: boolean;
}>> {
  const admin = getAdminClient();
  const depots = new Map<string, { connectionIds: Set<string>; sansConnexion: boolean }>();
  for (let debut = 0; ; debut += PAGE_SIZE) {
    const { data, error } = await admin
      .from("sites")
      .select("github_repository,github_connection_id")
      .not("github_repository", "is", null)
      .range(debut, debut + PAGE_SIZE - 1);
    if (error) throw new Error("Les dépôts liés aux sites ne peuvent pas être chargés.");
    for (const ligne of data ?? []) {
      if (typeof ligne.github_repository === "string") {
        const cle = ligne.github_repository.toLocaleLowerCase("en");
        const lien = depots.get(cle) ?? { connectionIds: new Set<string>(), sansConnexion: false };
        if (typeof ligne.github_connection_id === "string") {
          lien.connectionIds.add(ligne.github_connection_id);
        } else {
          lien.sansConnexion = true;
        }
        depots.set(cle, lien);
      }
    }
    if ((data?.length ?? 0) < PAGE_SIZE) break;
  }
  return depots;
}

async function lireProjetsVercelAssocies(
  connexions: IdentifiantsFournisseur[],
  plateformeDisponible: boolean,
): Promise<Map<string, Set<string | null>>> {
  const admin = getAdminClient();
  const associations = new Map<string, { connexions: Set<string>; historique: boolean }>();
  for (let debut = 0; ; debut += PAGE_SIZE) {
    const { data, error } = await admin
      .from("sites")
      .select("vercel_project_id,vercel_connection_id")
      .not("vercel_project_id", "is", null)
      .range(debut, debut + PAGE_SIZE - 1);
    if (error) throw new Error("Les projets Vercel liés aux sites ne peuvent pas être chargés.");
    for (const ligne of data ?? []) {
      if (typeof ligne.vercel_project_id !== "string") continue;
      const association = associations.get(ligne.vercel_project_id) ?? {
        connexions: new Set<string>(),
        historique: false,
      };
      if (typeof ligne.vercel_connection_id === "string") {
        association.connexions.add(ligne.vercel_connection_id);
      } else {
        association.historique = true;
      }
      associations.set(ligne.vercel_project_id, association);
    }
    if ((data?.length ?? 0) < PAGE_SIZE) break;
  }

  const projets = new Map<string, Set<string | null>>();
  for (const [projetId, association] of associations) {
    const comptes = new Set<string | null>(association.connexions);
    if (!association.connexions.size && association.historique) {
      if (connexions.length === 1 && connexions[0].connectionId) {
        comptes.add(connexions[0].connectionId);
      } else if (plateformeDisponible) {
        comptes.add(null);
      }
    }
    if (comptes.size === 1) projets.set(projetId, comptes);
  }
  return projets;
}

async function lireGitHub(
  token: string,
  page: number,
  depotsAssocies: Map<string, { connectionIds: Set<string>; sansConnexion: boolean }>,
  connectionId: string | null,
) {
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
      const lien = depot && depotsAssocies.get(depot.full_name.toLocaleLowerCase("en"));
      return depot && lien && (
        lien.sansConnexion ||
        (connectionId !== null && lien.connectionIds.has(connectionId))
      ) ? [depot] : [];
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

  const githubAutorise = roleAutorisePermission(authorization.role, "github.view");
  const vercelAutorise = roleAutorisePermission(authorization.role, "vercel.view");
  if (
    (parsed.data.provider !== "vercel" && githubAutorise) ||
    (parsed.data.provider !== "github" && vercelAutorise)
  ) {
    const limite = await consommerLimiteFournisseur(
      "provider_inventory",
      request,
      authorization.email,
    );
    if (limite === "limitee") return reponseLimiteFournisseur();
    if (limite === "indisponible") return reponseLimiteFournisseurIndisponible();
  }

  const github = {
    allowed: githubAutorise,
    configured: false,
    items: [] as Awaited<ReturnType<typeof lireGitHub>>["items"],
    next_page: null as number | null,
    error: null as string | null,
  };
  const vercel = {
    allowed: vercelAutorise,
    configured: false,
    items: [] as Awaited<ReturnType<typeof lireVercel>>["items"],
    next: null as string | null,
    error: null as string | null,
  };

  await Promise.all([
    (async () => {
      if (parsed.data.provider === "vercel") return;
      if (!githubAutorise) {
        github.error = "Votre rôle ne permet pas de consulter les dépôts GitHub.";
      } else {
        try {
          const depotsAssocies = await lireDepotsAssocies();
          const connexions = await lireConnexionsFournisseur("github");
          const jetons: IdentifiantsFournisseur[] = connexions;
          const jetonPlateforme = process.env.MGS_GITHUB_TOKEN?.trim();
          if (jetonPlateforme) {
            jetons.push({
              connectionId: null,
              provider: "github",
              accountName: process.env.MGS_GITHUB_OWNER?.trim() || null,
              token: jetonPlateforme,
              teamId: null,
            });
          }
          github.configured = jetons.length > 0;
          if (jetons.length === 0) {
            github.error = "Aucun administrateur n’a connecté de compte GitHub.";
            return;
          }
          if (depotsAssocies.size > 0) {
            const resultats = await Promise.allSettled(
              jetons.map(async (connexion) => ({
                connexion,
                resultat: await lireGitHub(
                  connexion.token,
                  parsed.data.github_page,
                  depotsAssocies,
                  connexion.connectionId,
                ),
              })),
            );
              const valides = resultats.flatMap((resultat) =>
                resultat.status === "fulfilled" ? [resultat.value] : [],
              );
            if (valides.length === 0) {
              const erreur = resultats.find((resultat) => resultat.status === "rejected");
              throw erreur?.status === "rejected" && erreur.reason instanceof Error
                ? erreur.reason
                : new Error("Les dépôts GitHub sont indisponibles.");
            }
            const uniques = new Map<number, (typeof valides)[number]["resultat"]["items"][number] & {
              connection_id: string | null;
            }>();
            for (const { connexion, resultat } of valides) {
              for (const depot of resultat.items) {
                uniques.set(depot.id, { ...depot, connection_id: connexion.connectionId });
              }
            }
            github.items = [...uniques.values()];
            github.next_page = valides.some(({ resultat }) => resultat.next_page !== null)
              ? parsed.data.github_page + 1
              : null;
            if (valides.length < jetons.length) {
              github.error = "Certains comptes GitHub partagés sont indisponibles.";
            }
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
      } else {
        try {
          const connexions = await lireConnexionsFournisseur("vercel");
          const jetons: IdentifiantsFournisseur[] = connexions;
          const jetonPlateforme = process.env.MGS_VERCEL_TOKEN?.trim();
          if (jetonPlateforme) {
            jetons.push({
              connectionId: null,
              provider: "vercel",
              accountName: null,
              token: jetonPlateforme,
              teamId: process.env.MGS_VERCEL_TEAM_ID?.trim() || null,
            });
          }
          vercel.configured = jetons.length > 0;
          if (jetons.length === 0) {
            vercel.error = "Aucun administrateur n’a connecté de compte Vercel.";
            return;
          }
          const projetsAssocies = await lireProjetsVercelAssocies(
            connexions,
            Boolean(jetonPlateforme),
          );
          let indexConnexion = 0;
          let curseur: string | undefined;
          if (parsed.data.vercel_from?.startsWith("~")) {
            const separateur = parsed.data.vercel_from.indexOf(".");
            const indexLu = Number(parsed.data.vercel_from.slice(1, separateur < 0 ? undefined : separateur));
            if (!Number.isSafeInteger(indexLu) || indexLu < 0 || indexLu >= jetons.length) {
              throw new Error("Le curseur de compte Vercel est invalide.");
            }
            indexConnexion = indexLu;
            curseur = separateur >= 0 ? parsed.data.vercel_from.slice(separateur + 1) || undefined : undefined;
          } else {
            curseur = parsed.data.vercel_from;
          }
          const connexion = jetons[indexConnexion];
          const resultat = await lireVercel(connexion.token, connexion.teamId ?? undefined, curseur);
          vercel.items = resultat.items.flatMap((projet) => {
            const comptesAutorises = projetsAssocies.get(projet.id);
            return comptesAutorises?.has(connexion.connectionId)
              ? [{ ...projet, connection_id: connexion.connectionId }]
              : [];
          });
          vercel.next = resultat.next
            ? `~${indexConnexion}.${resultat.next}`
            : indexConnexion + 1 < jetons.length ? `~${indexConnexion + 1}` : null;
        } catch (error) {
          console.error("[mgs-development-providers] Inventaire Vercel indisponible.", error);
          vercel.error = error instanceof Error ? error.message : "Vercel est indisponible.";
        }
      }
    })(),
  ]);

  return NextResponse.json(
    { github, vercel },
    { headers: { "Cache-Control": "no-store, private" } },
  );
}
