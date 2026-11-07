import { NextResponse } from "next/server";
import { z } from "zod";

import { journaliserAction } from "@/lib/admin-journal";
import { exigerCodePersonnel } from "@/lib/admin-step-up-http";
import { lireJsonRequeteLimite, verifierLimiteFournisseur } from "@/lib/admin-provider-rate-limit";
import { jetonCompte } from "@/lib/comptes-fournisseurs";
import { cheminSensible, cheminValide, masquerSecrets } from "@/lib/github-source-safety";
import { roleAutorisePermission } from "@/lib/permissions-administration";
import { requirePlatformPermission } from "@/lib/platform-admin-auth";
import { getAdminClient } from "@/lib/supabase-admin";

/**
 * Consultation et modification collaborative des depots des comptes GitHub
 * personnels, depuis le Centre et par le serveur.
 *
 * Le jeton utilise est celui du proprietaire du compte : il ne quitte jamais
 * le serveur, et `jetonCompte()` ne le sert qu'au proprietaire ou, quand le
 * compte est partage, aux autres administrateurs. Les memes regles que
 * l'editeur des sites s'appliquent :
 *
 *   - aucune ecriture sur la branche par defaut : chaque modification part sur
 *     une branche `mgs/collaboration/...`, creee au besoin depuis la branche par
 *     defaut ; seule une pull request propose la fusion, que le proprietaire
 *     relit et fusionne lui-meme dans GitHub ;
 *   - fichiers sensibles refuses, secrets masques a la lecture et refuses a
 *     l'ecriture ;
 *   - chaque ecriture verifie le SHA lu : deux administrateurs ne s'ecrasent
 *     pas en silence ;
 *   - ecriture : development.edit + github.manage + code de securite personnel.
 */

const ENTETES = { "Cache-Control": "no-store, private" };
const DELAI_REQUETE_MS = 8_000;
const TAILLE_FICHIER_MAX = 512 * 1024;
const ENTREES_MAX = 500;
const DEPOT = /^[A-Za-z0-9_.-]+\/[A-Za-z0-9_.-]+$/;
const BRANCHE_COLLABORATION = /^mgs\/collaboration\/[A-Za-z0-9._-]+(?:\/[A-Za-z0-9._-]+)*$/;
const TAILLE_CORPS_MAX = 2 * 1024 * 1024;

const lectureSchema = z.object({
  compte_id: z.string().uuid(),
  repository: z.string().regex(DEPOT).max(201),
  path: z.string().max(1_500).optional().default(""),
  ref: z.string().min(1).max(200).regex(/^[A-Za-z0-9._/-]+$/).optional(),
});

const ecritureSchema = z.object({
  compte_id: z.string().uuid(),
  repository: z.string().regex(DEPOT).max(201),
  branch: z.string().max(200).regex(BRANCHE_COLLABORATION).refine((branche) => !branche.includes("..")),
  path: z.string().min(1).max(1_500),
  content: z.string().max(TAILLE_FICHIER_MAX),
  sha: z.string().regex(/^[a-f0-9]{40}$/i).nullable(),
  message: z.string().trim().min(3).max(120).regex(/^[^\r\n\u0000-\u001f\u007f]+$/),
}).strict();

const pullRequestSchema = z.object({
  compte_id: z.string().uuid(),
  repository: z.string().regex(DEPOT).max(201),
  branch: z.string().max(200).regex(BRANCHE_COLLABORATION).refine((branche) => !branche.includes("..")),
  title: z.string().trim().min(3).max(120),
  body: z.string().max(2_000).optional(),
}).strict();

class ErreurGitHub extends Error {
  constructor(readonly status: number) {
    super(`GitHub HTTP ${status}`);
  }
}

function base(repository: string): string {
  const [owner, repo] = repository.split("/");
  return `https://api.github.com/repos/${encodeURIComponent(owner)}/${encodeURIComponent(repo)}`;
}

function cheminApi(path: string): string {
  return path.split("/").map(encodeURIComponent).join("/");
}

async function githubJson<T>(url: string | URL, token: string, init?: RequestInit): Promise<T> {
  const response = await fetch(url, {
    ...init,
    headers: {
      Accept: "application/vnd.github+json",
      Authorization: `Bearer ${token}`,
      "X-GitHub-Api-Version": "2022-11-28",
      ...(init?.body ? { "Content-Type": "application/json" } : {}),
    },
    cache: "no-store",
    signal: AbortSignal.timeout(DELAI_REQUETE_MS),
  });
  if (!response.ok) {
    await response.body?.cancel();
    throw new ErreurGitHub(response.status);
  }
  return await response.json() as T;
}

function reponseGitHub(error: unknown, contexte: string) {
  if (error instanceof ErreurGitHub) {
    const message = error.status === 404
      ? "Dépôt, branche ou fichier introuvable pour ce compte."
      : error.status === 403 || error.status === 401
        ? "Le jeton de ce compte n’a pas les droits nécessaires sur ce dépôt."
        : error.status === 409 || error.status === 422
          ? "GitHub a refusé la modification : le fichier a peut-être changé. Rechargez-le."
          : `GitHub a refusé la demande (HTTP ${error.status}).`;
    return NextResponse.json({ error: message }, { status: error.status === 404 ? 404 : 409, headers: ENTETES });
  }
  console.error(`[mgs-comptes-fichiers] ${contexte}`, error);
  return NextResponse.json({ error: "GitHub est momentanément indisponible." }, { status: 503, headers: ENTETES });
}

async function autoriserEcriture(request: Request) {
  const authorization = await requirePlatformPermission(request, "development.edit");
  if ("response" in authorization) return authorization;
  if (!roleAutorisePermission(authorization.role, "github.manage")) {
    return { response: NextResponse.json({ error: "Votre rôle ne permet pas de modifier ces dépôts." }, { status: 403, headers: ENTETES }) };
  }
  return authorization;
}

export async function GET(request: Request) {
  const authorization = await requirePlatformPermission(request, "development.view");
  if ("response" in authorization) return authorization.response;
  if (!roleAutorisePermission(authorization.role, "github.view")) {
    return NextResponse.json({ error: "Accès aux dépôts GitHub refusé." }, { status: 403, headers: ENTETES });
  }
  const parsed = lectureSchema.safeParse(Object.fromEntries(new URL(request.url).searchParams));
  if (!parsed.success || (parsed.data.path && !cheminValide(parsed.data.path))) {
    return NextResponse.json({ error: "Dépôt ou chemin invalide." }, { status: 400, headers: ENTETES });
  }
  if (parsed.data.path && cheminSensible(parsed.data.path)) {
    return NextResponse.json({ error: "Ce fichier sensible ne s’ouvre pas depuis le Centre." }, { status: 403, headers: ENTETES });
  }
  const limite = await verifierLimiteFournisseur(
    "provider_repository",
    request,
    authorization.email,
  );
  if (limite) return limite;
  const compte = await jetonCompte(parsed.data.compte_id, authorization.email, "github");
  if ("erreur" in compte) return NextResponse.json({ error: compte.erreur }, { status: compte.status, headers: ENTETES });

  try {
    const depot = await githubJson<{ default_branch?: unknown; full_name?: unknown }>(base(parsed.data.repository), compte.token);
    const brancheDefaut = typeof depot.default_branch === "string" ? depot.default_branch : null;
    const branche = parsed.data.ref ?? brancheDefaut;
    const url = new URL(`${base(parsed.data.repository)}/contents${parsed.data.path ? `/${cheminApi(parsed.data.path)}` : ""}`);
    if (branche) url.searchParams.set("ref", branche);
    const entree = await githubJson<unknown>(url, compte.token);

    if (Array.isArray(entree)) {
      const entries = entree.flatMap((item: { name?: unknown; path?: unknown; type?: unknown; size?: unknown }) =>
        typeof item.name === "string" && typeof item.path === "string" &&
          (item.type === "file" || item.type === "dir") && !cheminSensible(item.path)
          ? [{ name: item.name, path: item.path, type: item.type, size: typeof item.size === "number" ? item.size : null }]
          : [],
      ).sort((a, b) => a.type === b.type ? a.name.localeCompare(b.name) : a.type === "dir" ? -1 : 1).slice(0, ENTREES_MAX);
      return NextResponse.json(
        { kind: "directory", path: parsed.data.path, branch: branche, default_branch: brancheDefaut, entries },
        { headers: ENTETES },
      );
    }

    const fichier = entree as { type?: unknown; path?: unknown; size?: unknown; encoding?: unknown; content?: unknown; sha?: unknown };
    if (
      fichier.type !== "file" || fichier.path !== parsed.data.path || typeof fichier.size !== "number" ||
      fichier.size > TAILLE_FICHIER_MAX || fichier.encoding !== "base64" || typeof fichier.content !== "string"
    ) {
      return NextResponse.json({ error: "Fichier non texte ou trop volumineux pour l’éditeur." }, { status: 415, headers: ENTETES });
    }
    const octets = Buffer.from(fichier.content, "base64");
    let source: string;
    try {
      if (octets.includes(0)) throw new Error("binaire");
      source = new TextDecoder("utf-8", { fatal: true }).decode(octets);
    } catch {
      return NextResponse.json({ error: "Fichier binaire : il ne s’ouvre pas dans l’éditeur." }, { status: 415, headers: ENTETES });
    }
    const masque = masquerSecrets(source);
    return NextResponse.json({
      kind: "file",
      path: parsed.data.path,
      branch: branche,
      default_branch: brancheDefaut,
      sha: typeof fichier.sha === "string" ? fichier.sha : null,
      content: masque.contenu,
      secrets_masked: masque.masquages,
    }, { headers: ENTETES });
  } catch (error) {
    return reponseGitHub(error, "Lecture impossible.");
  }
}

export async function PUT(request: Request) {
  const authorization = await autoriserEcriture(request);
  if ("response" in authorization) return authorization.response;
  const corps = await lireJsonRequeteLimite(request, TAILLE_CORPS_MAX);
  if (corps.tropVolumineux) {
    return NextResponse.json({ error: "La requête dépasse la taille maximale autorisée." }, { status: 413, headers: ENTETES });
  }
  const parsed = ecritureSchema.safeParse(corps.data);
  if (!parsed.success || !cheminValide(parsed.data.path)) {
    return NextResponse.json({ error: "Modification invalide (branche mgs/collaboration/… requise)." }, { status: 400, headers: ENTETES });
  }
  if (cheminSensible(parsed.data.path)) {
    return NextResponse.json({ error: "Les fichiers sensibles ne s’enregistrent pas depuis le Centre." }, { status: 403, headers: ENTETES });
  }
  if (masquerSecrets(parsed.data.content).masquages > 0) {
    return NextResponse.json({ error: "Le contenu ressemble à un secret. Retirez cette valeur avant d’enregistrer." }, { status: 422, headers: ENTETES });
  }
  const codeRequis = await exigerCodePersonnel(request, authorization.email);
  if (codeRequis) return codeRequis;
  const limite = await verifierLimiteFournisseur(
    "provider_repository_write",
    request,
    authorization.email,
  );
  if (limite) return limite;
  const compte = await jetonCompte(parsed.data.compte_id, authorization.email, "github");
  if ("erreur" in compte) return NextResponse.json({ error: compte.erreur }, { status: compte.status, headers: ENTETES });

  const racine = base(parsed.data.repository);
  const { token } = compte;
  try {
    const depot = await githubJson<{ default_branch?: unknown }>(racine, token);
    if (typeof depot.default_branch !== "string" || depot.default_branch === parsed.data.branch) {
      return NextResponse.json({ error: "La branche par défaut est protégée." }, { status: 403, headers: ENTETES });
    }
    // La branche de collaboration est creee a la premiere ecriture, depuis la
    // tete de la branche par defaut.
    const tete = await fetch(`${racine}/git/ref/${encodeURIComponent(`heads/${parsed.data.branch}`)}`, {
      headers: { Accept: "application/vnd.github+json", Authorization: `Bearer ${token}`, "X-GitHub-Api-Version": "2022-11-28" },
      cache: "no-store",
      signal: AbortSignal.timeout(DELAI_REQUETE_MS),
    });
    await tete.body?.cancel();
    if (tete.status === 404) {
      const defaut = await githubJson<{ object?: { sha?: unknown } }>(
        `${racine}/git/ref/${encodeURIComponent(`heads/${depot.default_branch}`)}`,
        token,
      );
      if (typeof defaut.object?.sha !== "string") throw new ErreurGitHub(409);
      await githubJson(`${racine}/git/refs`, token, {
        method: "POST",
        body: JSON.stringify({ ref: `refs/heads/${parsed.data.branch}`, sha: defaut.object.sha }),
      });
    } else if (!tete.ok) {
      throw new ErreurGitHub(tete.status);
    }

    const url = new URL(`${racine}/contents/${cheminApi(parsed.data.path)}`);
    url.searchParams.set("ref", parsed.data.branch);
    let shaActuel: string | null = null;
    try {
      const actuel = await githubJson<{ type?: unknown; sha?: unknown }>(url, token);
      if (actuel.type !== "file" || typeof actuel.sha !== "string") throw new ErreurGitHub(409);
      shaActuel = actuel.sha;
    } catch (error) {
      if (!(error instanceof ErreurGitHub && error.status === 404)) throw error;
    }
    if (shaActuel !== parsed.data.sha) {
      return NextResponse.json(
        { error: "Le fichier a changé sur cette branche depuis son chargement. Rechargez-le avant d’enregistrer." },
        { status: 409, headers: ENTETES },
      );
    }
    const enregistre = await githubJson<{ content?: { sha?: unknown } | null; commit?: { sha?: unknown } | null }>(
      `${racine}/contents/${cheminApi(parsed.data.path)}`,
      token,
      {
        method: "PUT",
        body: JSON.stringify({
          message: parsed.data.message,
          content: Buffer.from(parsed.data.content, "utf8").toString("base64"),
          branch: parsed.data.branch,
          ...(shaActuel ? { sha: shaActuel } : {}),
        }),
      },
    );
    const commit = typeof enregistre.commit?.sha === "string" ? enregistre.commit.sha : null;
    await journaliserAction(getAdminClient(), authorization.email, {
      action: "fichier_compte_personnel_modifie",
      cible: "admin_provider_accounts",
      cible_id: compte.compte.id,
      avant: { sha: shaActuel },
      apres: { sha: commit },
      detail: {
        proprietaire: compte.compte.admin_email,
        depot: parsed.data.repository,
        branche: parsed.data.branch,
        chemin: parsed.data.path,
        message: parsed.data.message,
      },
    });
    return NextResponse.json({
      branch: parsed.data.branch,
      path: parsed.data.path,
      commit,
      sha: typeof enregistre.content?.sha === "string" ? enregistre.content.sha : null,
    }, { headers: ENTETES });
  } catch (error) {
    return reponseGitHub(error, "Ecriture impossible.");
  }
}

/** Propose la fusion de la branche de collaboration : jamais de fusion ici. */
export async function POST(request: Request) {
  const authorization = await autoriserEcriture(request);
  if ("response" in authorization) return authorization.response;
  const corps = await lireJsonRequeteLimite(request, TAILLE_CORPS_MAX);
  if (corps.tropVolumineux) {
    return NextResponse.json({ error: "La requête dépasse la taille maximale autorisée." }, { status: 413, headers: ENTETES });
  }
  const parsed = pullRequestSchema.safeParse(corps.data);
  if (!parsed.success) {
    return NextResponse.json({ error: "Pull request invalide." }, { status: 400, headers: ENTETES });
  }
  const codeRequis = await exigerCodePersonnel(request, authorization.email);
  if (codeRequis) return codeRequis;
  const limite = await verifierLimiteFournisseur(
    "provider_repository_write",
    request,
    authorization.email,
  );
  if (limite) return limite;
  const compte = await jetonCompte(parsed.data.compte_id, authorization.email, "github");
  if ("erreur" in compte) return NextResponse.json({ error: compte.erreur }, { status: compte.status, headers: ENTETES });

  const racine = base(parsed.data.repository);
  try {
    const depot = await githubJson<{ default_branch?: unknown }>(racine, compte.token);
    if (typeof depot.default_branch !== "string") throw new ErreurGitHub(409);
    const pull = await githubJson<{ number?: unknown; html_url?: unknown }>(`${racine}/pulls`, compte.token, {
      method: "POST",
      body: JSON.stringify({
        title: parsed.data.title,
        head: parsed.data.branch,
        base: depot.default_branch,
        body: [
          parsed.data.body ?? "",
          `Proposée depuis le Centre de contrôle MGS par ${authorization.email}.`,
        ].filter(Boolean).join("\n\n"),
      }),
    });
    await journaliserAction(getAdminClient(), authorization.email, {
      action: "pull_request_compte_personnel_creee",
      cible: "admin_provider_accounts",
      cible_id: compte.compte.id,
      apres: { numero: pull.number ?? null },
      detail: { proprietaire: compte.compte.admin_email, depot: parsed.data.repository, branche: parsed.data.branch },
    });
    return NextResponse.json(
      { number: typeof pull.number === "number" ? pull.number : null },
      { status: 201, headers: ENTETES },
    );
  } catch (error) {
    return reponseGitHub(error, "Pull request impossible.");
  }
}
