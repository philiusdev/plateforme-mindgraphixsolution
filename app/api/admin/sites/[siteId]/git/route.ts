import { NextResponse } from "next/server";
import { z } from "zod";

import { journaliserAction } from "@/lib/admin-journal";
import { exigerReauthentification } from "@/lib/admin-step-up-http";
import { jetonsSite } from "@/lib/comptes-fournisseurs";
import { requirePlatformPermission } from "@/lib/platform-admin-auth";
import { getAdminClient } from "@/lib/supabase-admin";

/**
 * Actions git ciblées sur le dépôt d'un site client : suppression d'une
 * branche et fermeture d'une pull request.
 *
 * Ce module ne réplique pas le parcours complet (édition, fusion : voir
 * /api/admin/sites/[siteId]/code). Il comble les deux gestes manquants pour
 * nettoyer un dépôt de client sans ouvrir GitHub :
 *
 *   - `delete_branch` : retire la branche du serveur. La branche par défaut
 *     est REFUSÉE, quelle que soit la permission. Une erreur de saisie ne
 *     peut donc pas effacer la ligne de production. Un commit orphelinement
 *     supprimé reste récupérable ~90 jours côté GitHub, mais rien ne le
 *     garantit : la console exige le code personnel.
 *   - `close_pull_request` : ferme une PR sans la fusionner. La fusion
 *     reste sous `production.deploy` via l'éditeur de code.
 */

export const maxDuration = 60;

const DELAI_GITHUB_MS = 8_000;
const BRANCHE_VALIDE = /^(?!HEAD$|refs\/)[A-Za-z0-9._/-]{1,200}$/;

const actionSchema = z.discriminatedUnion("action", [
  z.object({
    action: z.literal("delete_branch"),
    branch: z.string().trim().regex(BRANCHE_VALIDE, "Branche invalide."),
  }).strict(),
  z.object({
    action: z.literal("close_pull_request"),
    number: z.number().int().min(1).max(1_000_000),
  }).strict(),
]);

const paramsSchema = z.object({ siteId: z.string().uuid() });

function reponse(corps: unknown, status = 200): NextResponse {
  return NextResponse.json(corps, { status, headers: { "Cache-Control": "no-store, private" } });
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

export async function POST(
  request: Request,
  { params }: { params: Promise<{ siteId: string }> },
) {
  const authorization = await requirePlatformPermission(request, "github.manage");
  if ("response" in authorization) return authorization.response;

  const reauthentification = await exigerReauthentification(request, authorization.email);
  if (reauthentification) return reauthentification;

  const parsedParams = paramsSchema.safeParse(await params.catch(() => null));
  if (!parsedParams.success) return reponse({ error: "Site invalide." }, 400);

  const corpsBrut = await request.json().catch(() => null);
  const corps = actionSchema.safeParse(corpsBrut);
  if (!corps.success) {
    return reponse({ error: "Action git invalide." }, 400);
  }

  const admin = getAdminClient();
  const { data: site, error } = await admin
    .from("sites")
    .select("id,name,github_repository")
    .eq("id", parsedParams.data.siteId)
    .maybeSingle();
  if (error) {
    console.error("[mgs-git] Lecture du site impossible.", error.message);
    return reponse({ error: "La fiche du site est indisponible." }, 503);
  }
  if (!site) return reponse({ error: "Site introuvable." }, 404);
  if (typeof site.github_repository !== "string" || !site.github_repository.includes("/")) {
    return reponse({ error: "Aucun dépôt GitHub n’est associé à ce site." }, 409);
  }
  const [owner, repo] = site.github_repository.split("/");
  if (!owner || !repo || !/^[A-Za-z0-9_.-]+$/.test(owner) || !/^[A-Za-z0-9_.-]+$/.test(repo)) {
    return reponse({ error: "La référence du dépôt associé est invalide." }, 409);
  }

  const jetons = await jetonsSite(site.id);
  const token = jetons.githubToken;
  if (!token) {
    return reponse({ error: jetons.erreur ?? "L’intégration GitHub n’est pas configurée côté serveur." }, 503);
  }
  const base = `https://api.github.com/repos/${encodeURIComponent(owner)}/${encodeURIComponent(repo)}`;

  if (corps.data.action === "delete_branch") {
    const branch = corps.data.branch;

    /** La branche par défaut du dépôt est refusée, sans exception. */
    const reponseRepo = await github(base, token).catch(() => null);
    if (!reponseRepo || !reponseRepo.ok) {
      return reponse({ error: "Le dépôt GitHub est introuvable ou inaccessible avec le jeton configuré." }, 502);
    }
    const depot = (await reponseRepo.json().catch(() => null)) as { default_branch?: unknown } | null;
    const defaultBranch = typeof depot?.default_branch === "string" ? depot.default_branch : null;
    if (!defaultBranch) {
      return reponse({ error: "GitHub n’a pas renvoyé la branche par défaut ; suppression refusée." }, 502);
    }
    if (branch === defaultBranch) {
      return reponse({ error: `La branche par défaut « ${defaultBranch} » ne peut pas être supprimée depuis la console.` }, 403);
    }

    /** Vérifie l'existence avant de supprimer : l'API refs répond 204 même pour une ref absente — le journal ne doit pas enregistrer de faux succès. */
    const reponseExistence = await github(
      `${base}/git/ref/heads/${encodeURIComponent(branch).replace(/%2F/g, "/")}`,
      token,
    ).catch(() => null);
    if (reponseExistence && reponseExistence.status === 404) {
      return reponse({ error: "Cette branche n’existe pas (ou plus) sur le dépôt." }, 404);
    }

    const reponseSuppression = await github(
      `${base}/git/refs/heads/${encodeURIComponent(branch).replace(/%2F/g, "/")}`,
      token,
      { method: "DELETE" },
    ).catch(() => null);
    if (!reponseSuppression) {
      return reponse({ error: "GitHub n’a pas répondu ; la suppression n’a peut-être pas eu lieu." }, 502);
    }
    if (reponseSuppression.status === 404) {
      return reponse({ error: "Cette branche n’existe pas (ou plus) sur le dépôt." }, 404);
    }
    if (!reponseSuppression.ok && reponseSuppression.status !== 204) {
      const detail = (await reponseSuppression.json().catch(() => null)) as { message?: unknown } | null;
      return reponse(
        { error: typeof detail?.message === "string" ? `GitHub refuse : ${detail.message.slice(0, 200)}` : "GitHub a refusé la suppression de la branche." },
        502,
      );
    }

    await journaliserAction(admin, authorization.email, {
      action: "branche_developpement_supprimee",
      cible: "sites",
      cible_id: site.id,
      avant: { branche: branch },
      apres: null,
      detail: { site_name: site.name, depot: `${owner}/${repo}` },
    });

    return reponse({ ok: true, branch });
  }

  // close_pull_request
  const numero = corps.data.number;
  const reponsePR = await github(`${base}/pulls/${numero}`, token, {
    method: "PATCH",
    coros: { state: "closed" },
  }).catch(() => null);
  if (!reponsePR) {
    return reponse({ error: "GitHub n’a pas répondu ; la fermeture n’a peut-être pas eu lieu." }, 502);
  }
  if (reponsePR.status === 404) {
    return reponse({ error: `Aucune pull request #${numero} sur ce dépôt.` }, 404);
  }
  if (!reponsePR.ok) {
    const detail = (await reponsePR.json().catch(() => null)) as { message?: unknown } | null;
    return reponse(
      { error: typeof detail?.message === "string" ? `GitHub refuse : ${detail.message.slice(0, 200)}` : "GitHub a refusé la fermeture." },
      502,
    );
  }
  const pull = (await reponsePR.json().catch(() => null)) as { number?: unknown; state?: unknown; merged_at?: unknown } | null;

  await journaliserAction(admin, authorization.email, {
    action: "pull_request_fermee",
    cible: "sites",
    cible_id: site.id,
    avant: { numero, state: "open" },
    apres: { numero, state: typeof pull?.state === "string" ? pull.state : "closed", fusionnee: Boolean(pull?.merged_at) },
    detail: { site_name: site.name, depot: `${owner}/${repo}` },
  });

  return reponse({ ok: true, number: numero });
}
