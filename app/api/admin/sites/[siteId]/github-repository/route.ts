import { NextResponse } from "next/server";
import { z } from "zod";

import { journaliserAction } from "@/lib/admin-journal";
import { exigerCodePersonnel } from "@/lib/admin-step-up-http";
import { jetonCompte } from "@/lib/comptes-fournisseurs";
import { lireJsonRequeteLimite, verifierLimiteFournisseur } from "@/lib/admin-provider-rate-limit";
import { roleAutorisePermission } from "@/lib/permissions-administration";
import { requirePlatformPermission } from "@/lib/platform-admin-auth";
import { getAdminClient } from "@/lib/supabase-admin";

/**
 * Rattache explicitement un depot GitHub accessible a un site, sans modifier
 * son projet Vercel ni ses autres parametres.
 */

const paramsSchema = z.object({ siteId: z.string().uuid() });
const repoSchema = z.string().trim().min(3).max(201).regex(/^[A-Za-z0-9_.-]+\/[A-Za-z0-9_.-]+$/);
const mutationSchema = z.object({
  repository: repoSchema,
  compte_id: z.string().uuid(),
  expected_repository: repoSchema.nullable(),
  expected_compte_id: z.string().uuid().nullable(),
  confirm_switch: z.boolean().default(false),
}).strict();
const DELAI_REQUETE_MS = 8_000;
const TAILLE_REPONSE_MAX = 1_048_576;

type LiaisonSite = {
  github_repository: string | null;
  compte_github_id: string | null;
};

async function lireLiaison(siteId: string): Promise<
  { liaison: LiaisonSite; error: null } | { liaison: null; error: NextResponse }
> {
  const { data, error } = await getAdminClient()
    .from("sites")
    .select("github_repository,compte_github_id")
    .eq("id", siteId)
    .maybeSingle();
  if (error) {
    console.error("[mgs-site-github-repository] Lecture du site impossible.", error.message);
    return { liaison: null, error: NextResponse.json({ error: "Le site est momentanément indisponible." }, { status: 503 }) };
  }
  if (!data) {
    return { liaison: null, error: NextResponse.json({ error: "Site introuvable." }, { status: 404 }) };
  }
  return {
    liaison: {
      github_repository: typeof data.github_repository === "string" ? data.github_repository : null,
      compte_github_id: typeof data.compte_github_id === "string" ? data.compte_github_id : null,
    },
    error: null,
  };
}

async function lireDepotGitHub(owner: string, repo: string, token: string): Promise<{
  status: number;
  full_name: string | null;
} | null> {
  const url = new URL(
    `https://api.github.com/repos/${encodeURIComponent(owner)}/${encodeURIComponent(repo)}`,
  );
  const response = await fetch(url, {
    headers: {
      Accept: "application/vnd.github+json",
      Authorization: `Bearer ${token}`,
      "X-GitHub-Api-Version": "2022-11-28",
    },
    cache: "no-store",
    signal: AbortSignal.timeout(DELAI_REQUETE_MS),
  });
  if (!response.ok) {
    await response.body?.cancel();
    return { status: response.status, full_name: null };
  }
  const annonce = Number(response.headers.get("content-length"));
  if (Number.isFinite(annonce) && annonce > TAILLE_REPONSE_MAX) {
    await response.body?.cancel();
    return { status: 502, full_name: null };
  }
  const lecteur = response.body?.getReader();
  if (!lecteur) return { status: 502, full_name: null };
  let taille = 0;
  const morceaux: Uint8Array[] = [];
  try {
    while (true) {
      const { done, value } = await lecteur.read();
      if (done) break;
      taille += value.byteLength;
      if (taille > TAILLE_REPONSE_MAX) {
        await lecteur.cancel();
        return { status: 502, full_name: null };
      }
      morceaux.push(value);
    }
    const contenu = JSON.parse(Buffer.concat(morceaux.map((morceau) => Buffer.from(morceau))).toString("utf8")) as {
      full_name?: unknown;
    };
    return {
      status: 200,
      full_name: typeof contenu.full_name === "string" ? contenu.full_name : null,
    };
  } catch {
    await lecteur.cancel().catch(() => undefined);
    return { status: 502, full_name: null };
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
  if (!params.success) return NextResponse.json({ error: "Identifiant de site invalide." }, { status: 400 });
  const resultat = await lireLiaison(params.data.siteId);
  if (resultat.error) return resultat.error;
  return NextResponse.json(resultat.liaison, {
    headers: { "Cache-Control": "no-store, private" },
  });
}

export async function POST(
  request: Request,
  context: { params: Promise<{ siteId: string }> },
) {
  const authorization = await requirePlatformPermission(request, "development.edit");
  if ("response" in authorization) return authorization.response;
  if (
    !roleAutorisePermission(authorization.role, "development.edit") ||
    !roleAutorisePermission(authorization.role, "github.manage")
  ) {
    return NextResponse.json({ error: "Votre rôle ne permet pas de rattacher un dépôt GitHub." }, { status: 403 });
  }
  const confirmation = await exigerCodePersonnel(request, authorization.email);
  if (confirmation) return confirmation;

  const params = paramsSchema.safeParse(await context.params);
  if (!params.success) return NextResponse.json({ error: "Identifiant de site invalide." }, { status: 400 });
  const corps = await lireJsonRequeteLimite(request, 8_192);
  if (corps.tropVolumineux) return NextResponse.json({ error: "La requête dépasse la taille autorisée." }, { status: 413 });
  const parsed = mutationSchema.safeParse(corps.data);
  if (!parsed.success) return NextResponse.json({ error: "Demande de rattachement invalide." }, { status: 400 });

  const limite = await verifierLimiteFournisseur("provider_repository_write", request, authorization.email);
  if (limite) return limite;

  const lecture = await lireLiaison(params.data.siteId);
  if (lecture.error) return lecture.error;
  const precedente = lecture.liaison;
  if (
    precedente.github_repository !== parsed.data.expected_repository ||
    precedente.compte_github_id !== parsed.data.expected_compte_id
  ) {
    return NextResponse.json(
      { error: "Le rattachement du site a changé. Rechargez l’éditeur avant de réessayer." },
      { status: 409 },
    );
  }
  const remplace = Boolean(precedente.github_repository || precedente.compte_github_id) && (
    precedente.github_repository?.toLowerCase() !== parsed.data.repository.toLowerCase() ||
    precedente.compte_github_id !== parsed.data.compte_id
  );
  if (remplace && !parsed.data.confirm_switch) {
    return NextResponse.json({ error: "Confirmez explicitement le changement de dépôt." }, { status: 409 });
  }
  if (
    precedente.github_repository?.toLowerCase() === parsed.data.repository.toLowerCase() &&
    precedente.compte_github_id === parsed.data.compte_id
  ) {
    return NextResponse.json({ error: "Ce dépôt est déjà rattaché à ce site." }, { status: 409 });
  }

  const compte = await jetonCompte(parsed.data.compte_id, authorization.email, "github");
  if ("erreur" in compte) return NextResponse.json({ error: compte.erreur }, { status: compte.status });
  const [owner, repo] = parsed.data.repository.split("/");

  try {
    const depot = await lireDepotGitHub(owner, repo, compte.token);
    if (!depot || depot.status === 404) {
      return NextResponse.json({ error: "Dépôt introuvable ou inaccessible avec ce compte." }, { status: 404 });
    }
    if (depot.status !== 200 || !depot.full_name) {
      return NextResponse.json({ error: "GitHub n’a pas pu vérifier ce dépôt." }, { status: 502 });
    }
    if (depot.full_name.toLowerCase() !== parsed.data.repository.toLowerCase()) {
      return NextResponse.json({ error: "GitHub a renvoyé un dépôt différent de celui demandé." }, { status: 502 });
    }

    const admin = getAdminClient();
    let update = admin
      .from("sites")
      .update({ github_repository: depot.full_name, compte_github_id: parsed.data.compte_id })
      .eq("id", params.data.siteId);
    update = precedente.github_repository === null
      ? update.is("github_repository", null)
      : update.eq("github_repository", precedente.github_repository);
    update = precedente.compte_github_id === null
      ? update.is("compte_github_id", null)
      : update.eq("compte_github_id", precedente.compte_github_id);
    const { data, error } = await update
      .select("id,github_repository,compte_github_id")
      .maybeSingle();
    if (error) {
      console.error("[mgs-site-github-repository] Rattachement impossible.", error.message);
      return NextResponse.json({ error: "Le dépôt n’a pas pu être enregistré sur le site." }, { status: 503 });
    }
    if (
      !data ||
      data.github_repository !== depot.full_name ||
      data.compte_github_id !== parsed.data.compte_id
    ) {
      return NextResponse.json(
        { error: "Le rattachement du site a changé avant l’enregistrement. Rechargez l’éditeur." },
        { status: 409 },
      );
    }
    await journaliserAction(admin, authorization.email, {
      action: "site_github_repository_link",
      cible: "sites",
      cible_id: params.data.siteId,
      avant: {
        github_repository: precedente.github_repository,
        compte_github_id: precedente.compte_github_id,
      },
      apres: {
        github_repository: data.github_repository,
        compte_github_id: data.compte_github_id,
      },
    });
    return NextResponse.json({
      github_repository: data.github_repository,
      compte_github_id: data.compte_github_id,
    }, { headers: { "Cache-Control": "no-store, private" } });
  } catch (error) {
    console.error("[mgs-site-github-repository] Vérification GitHub impossible.", error);
    return NextResponse.json({ error: "GitHub est momentanément indisponible pour ce dépôt." }, { status: 503 });
  }
}
