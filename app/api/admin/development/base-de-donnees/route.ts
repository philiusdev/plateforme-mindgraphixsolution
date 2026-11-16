import { NextResponse } from "next/server";
import { z } from "zod";

import { journaliserAction } from "@/lib/admin-journal";
import { exigerReauthentification } from "@/lib/admin-step-up-http";
import { requirePlatformPermission } from "@/lib/platform-admin-auth";
import { getAdminClient } from "@/lib/supabase-admin";

/**
 * Pilotage de la base de production, depuis la console.
 *
 * Deux operations, toutes les deux dispatch a workflow du depot de la
 * plateforme — jamais un SQL direct depuis le serveur :
 *
 *   - `appliquer_migrations` : lance le workflow « Base de donnees MGS » avec
 *     `appliquer_migrations_production=true`. C'est le SEUL chemin admis pour
 *     appliquer une migration en production.
 *   - `sauvegarde_complete` : lance le workflow « Sauvegarde production »
 *     (pg_dump, artifact telechargeable 30 jours).
 *
 * Toutes les deux sont reservees au role proprietaire, sous code personnel,
 * et journalisent leur lancement. Le GET expose l'etat des derniers runs pour
 * que la console affiche la preuve plutot que de faire confiance au dispatch.
 */

export const maxDuration = 60;

const DELAI_GITHUB_MS = 8_000;

/** Depot de la plateforme. `MGS_REPO_PLATEFORME` permet de le surcharger. */
function depotPlateforme(): { owner: string; repo: string } {
  const brut = process.env.MGS_REPO_PLATEFORME?.trim() ?? "philiusdev/plateforme-mindgraphixsolution";
  const [owner, repo] = brut.split("/");
  if (!owner || !repo || !/^[A-Za-z0-9_.-]+$/.test(owner) || !/^[A-Za-z0-9_.-]+$/.test(repo)) {
    return { owner: "philiusdev", repo: "plateforme-mindgraphixsolution" };
  }
  return { owner, repo };
}

const WORKFLOWS = {
  migrations: {
    fichier: "base-de-donnees.yml",
    libelle: "Base de données MGS",
    inputs: {
      appliquer_migrations_production: true,
      reparer_migration_site_suspension: false,
      configurer_smtp_production: false,
    },
  },
  sauvegarde: {
    fichier: "sauvegarde-production.yml",
    libelle: "Sauvegarde production (snapshot)",
    inputs: { confirmer: true },
  },
} as const;

const actionSchema = z.discriminatedUnion("action", [
  z.object({ action: z.literal("appliquer_migrations") }).strict(),
  z.object({ action: z.literal("sauvegarde_complete") }).strict(),
]);

function reponse(corps: unknown, status = 200): NextResponse {
  return NextResponse.json(corps, { status, headers: { "Cache-Control": "no-store, private" } });
}

function githubToken(): string | undefined {
  return process.env.MGS_GITHUB_TOKEN?.trim() || undefined;
}

async function github(url: string, token: string, init?: { method?: string; coros?: unknown }): Promise<Response> {
  return fetch(url, {
    method: init?.method ?? "GET",
    headers: {
      Authorization: `Bearer ${token}`,
      Accept: "application/vnd.github+json",
      "X-GitHub-Api-Version": "2022-11-28",
      ...(init?.coros !== undefined ? { "Content-Type": "application/json" } : {}),
    },
    ...(init?.coros !== undefined ? { body: JSON.stringify(init.coros) } : {}),
    cache: "no-store",
    signal: AbortSignal.timeout(DELAI_GITHUB_MS),
  });
}

/**
 * Lit la portée `workflow` du jeton serveur. GitHub renvoie l'en-tête
 * `x-oauth-scopes` sur chaque appel authentifié (jetons classiques et OAuth) ;
 * un jeton « fine-grained » n'en porte pas — l'état devient inconnu (`null`),
 * jamais une fausse alerte. C'est l'unique façon de savoir si le bouton
 * « Appliquer les migrations » pourra aboutir sans attendre le refus 403.
 */
async function lirePorteeWorkflow(token: string): Promise<boolean | null> {
  const { owner, repo } = depotPlateforme();
  const reponseEssai = await github(
    `https://api.github.com/repos/${encodeURIComponent(owner)}/${encodeURIComponent(repo)}/actions/workflows/${encodeURIComponent(WORKFLOWS.migrations.fichier)}/runs?per_page=1`,
    token,
  ).catch(() => null);
  if (!reponseEssai) return null;
  const entete = reponseEssai.headers.get("x-oauth-scopes");
  if (entete === null || entete === undefined) {
    // Jeton authentifié sans en-tête de portée : c'est un fine-grained PAT ou une
    // GitHub App — les dispatches fonctionnent par permission, non par portée.
    return null;
  }
  const portees = entete.split(",").map((part) => part.trim().toLowerCase()).filter(Boolean);
  return portees.includes("workflow");
}

type RunWorkflow = {
  id: number;
  statut: string | null;
  conclusion: string | null;
  declenche_par: string | null;
  branche: string | null;
  cree_le: string | null;
  url: string | null;
};

async function derniersRuns(fichier: string, token: string): Promise<RunWorkflow[]> {
  const { owner, repo } = depotPlateforme();
  const reponseRuns = await github(
    `https://api.github.com/repos/${encodeURIComponent(owner)}/${encodeURIComponent(repo)}/actions/workflows/${encodeURIComponent(fichier)}/runs?per_page=5`,
    token,
  ).catch(() => null);
  if (!reponseRuns || !reponseRuns.ok) return [];
  const corps = (await reponseRuns.json().catch(() => null)) as { workflow_runs?: unknown } | null;
  const runs = Array.isArray(corps?.workflow_runs) ? corps.workflow_runs : [];
  return runs.flatMap((brut) => {
    const entree = brut as Record<string, unknown> | null;
    if (!entree) return [];
    const id = typeof entree.id === "number" ? entree.id : null;
    if (id === null) return [];
    return [{
      id,
      statut: typeof entree.status === "string" ? entree.status : null,
      conclusion: typeof entree.conclusion === "string" ? entree.conclusion : null,
      declenche_par: typeof (entree.actor as { login?: unknown } | null)?.login === "string"
        ? (entree.actor as { login: string }).login
        : null,
      branche: typeof entree.head_branch === "string" ? entree.head_branch : null,
      cree_le: typeof entree.created_at === "string" ? entree.created_at : null,
      url: typeof entree.html_url === "string" ? entree.html_url : null,
    }];
  });
}

/** GET — etat des derniers runs des deux workflows. */
export async function GET(request: Request) {
  const authorization = await requirePlatformPermission(request, "development.view");
  if ("response" in authorization) return authorization.response;

  const token = githubToken();
  if (!token) {
    return reponse({ error: "Le jeton GitHub serveur n’est pas configuré ; l’état des workflows est indisponible." }, 503);
  }

  const [migrations, sauvegarde, porteeWorkflow] = await Promise.all([
    derniersRuns(WORKFLOWS.migrations.fichier, token),
    derniersRuns(WORKFLOWS.sauvegarde.fichier, token),
    lirePorteeWorkflow(token),
  ]);

  return reponse({
    depot: `${depotPlateforme().owner}/${depotPlateforme().repo}`,
    migrations,
    sauvegarde,
    github: { configure: true, portee_workflow: porteeWorkflow },
  });
}

/** POST — declenche un workflow de production (proprietaire + code personnel). */
export async function POST(request: Request) {
  const authorization = await requirePlatformPermission(request, "production.deploy");
  if ("response" in authorization) return authorization.response;

  const reauthentification = await exigerReauthentification(request, authorization.email);
  if (reauthentification) return reauthentification;

  const corpsBrut = await request.json().catch(() => null);
  const corps = actionSchema.safeParse(corpsBrut);
  if (!corps.success) return reponse({ error: "Action inconnue." }, 400);

  const token = githubToken();
  if (!token) {
    return reponse({
      error: "Le jeton GitHub serveur (MGS_GITHUB_TOKEN) n’est pas configuré ; impossible de lancer le workflow.",
    }, 503);
  }

  const flux = WORKFLOWS[corps.data.action === "appliquer_migrations" ? "migrations" : "sauvegarde"];
  const { owner, repo } = depotPlateforme();

  const reponseDispatch = await github(
    `https://api.github.com/repos/${encodeURIComponent(owner)}/${encodeURIComponent(repo)}/actions/workflows/${encodeURIComponent(flux.fichier)}/dispatches`,
    token,
    { method: "POST", coros: { ref: "master", inputs: flux.inputs } },
  ).catch(() => null);

  if (!reponseDispatch) {
    return reponse({ error: "GitHub n’a pas répondu ; le workflow n’a peut-être pas été lancé." }, 502);
  }
  if (reponseDispatch.status === 404) {
    return reponse({ error: `Le workflow « ${flux.libelle} » est introuvable sur le dépôt ${owner}/${repo} (ou le jeton n’y a pas accès).` }, 404);
  }
  if (reponseDispatch.status === 403) {
    return reponse({
      error: "Le jeton GitHub serveur n’a pas la portée « workflow ». Ajoutez-la au jeton (ou créez-en un dédié) dans Vercel.",
    }, 403);
  }
  if (!reponseDispatch.ok) {
    const detail = (await reponseDispatch.json().catch(() => null)) as { message?: unknown } | null;
    return reponse(
      { error: typeof detail?.message === "string" ? `GitHub refuse : ${detail.message.slice(0, 200)}` : "GitHub a refusé le dispatch." },
      502,
    );
  }

  const admin = getAdminClient();
  await journaliserAction(admin, authorization.email, {
    action: corps.data.action === "appliquer_migrations"
      ? "migrations_production_lancees"
      : "sauvegarde_production_lancee",
    cible: "base_de_donnees",
    cible_id: null,
    avant: null,
    apres: { workflow: flux.fichier, ref: "master" },
    detail: { depot: `${owner}/${repo}` },
  });

  return reponse(
    {
      ok: true,
      workflow: flux.fichier,
      message: `Le workflow « ${flux.libelle} » a été lancé. Suivez son exécution dans l’onglet Actions du dépôt, ou repassez sur cette carte.`,
    },
    202,
  );
}
