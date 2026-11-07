import { NextResponse } from "next/server";
import { z } from "zod";

import { roleAutorisePermission } from "@/lib/permissions-administration";
import { requirePlatformPermission } from "@/lib/platform-admin-auth";
import { lireIdentifiantsVercelPourProjet } from "@/lib/admin-provider-connections";
import {
  consommerLimiteFournisseur,
  reponseLimiteFournisseur,
  reponseLimiteFournisseurIndisponible,
} from "@/lib/admin-provider-rate-limit";

const parametres = z.object({
  project_id: z.string().trim().min(1).max(200).regex(/^[A-Za-z0-9_-]+$/),
  connection_id: z.string().uuid().optional(),
});

const LIMITE_DEPLOIEMENTS = 20;
const LIMITE_REPONSE = 1_048_576;
const DELAI_REQUETE_MS = 8_000;

type DeploiementVercel = {
  uid?: unknown;
  projectId?: unknown;
  name?: unknown;
  url?: unknown;
  inspectorUrl?: unknown;
  readyState?: unknown;
  state?: unknown;
  target?: unknown;
  created?: unknown;
  createdAt?: unknown;
  meta?: { githubCommitRef?: unknown; githubCommitSha?: unknown } | null;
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

function normaliserDeploiement(
  valeur: DeploiementVercel,
  projetId: string,
) {
  if (
    valeur.projectId !== projetId ||
    typeof valeur.uid !== "string" ||
    !/^[A-Za-z0-9_.-]{1,200}$/.test(valeur.uid)
  ) return null;

  const timestamp = typeof valeur.created === "number"
    ? valeur.created
    : typeof valeur.createdAt === "number"
      ? valeur.createdAt
      : typeof valeur.createdAt === "string" ? Number(valeur.createdAt) : Number.NaN;
  const date = Number.isFinite(timestamp) ? new Date(timestamp) : null;
  const etats = ["BUILDING", "ERROR", "INITIALIZING", "QUEUED", "READY", "CANCELED", "BLOCKED"];
  const etat = typeof valeur.readyState === "string" && etats.includes(valeur.readyState)
    ? valeur.readyState
    : typeof valeur.state === "string" && etats.includes(valeur.state)
      ? valeur.state
      : "UNKNOWN";
  const domaine = typeof valeur.url === "string" && /^[A-Za-z0-9.-]+\.vercel\.app$/i.test(valeur.url)
    ? `https://${valeur.url}`
    : null;
  let inspecteur: string | null = null;
  if (typeof valeur.inspectorUrl === "string") {
    try {
      const url = new URL(valeur.inspectorUrl);
      if (url.protocol === "https:" && url.hostname === "vercel.com") inspecteur = url.toString();
    } catch {
      inspecteur = null;
    }
  }

  return {
    id: valeur.uid,
    name: typeof valeur.name === "string" ? valeur.name.slice(0, 100) : "Déploiement",
    url: domaine,
    inspector_url: inspecteur,
    state: etat,
    target: valeur.target === "production" ? "production" : "preview",
    created_at: date && Number.isFinite(date.getTime()) ? date.toISOString() : null,
    branch: typeof valeur.meta?.githubCommitRef === "string"
      ? valeur.meta.githubCommitRef.slice(0, 255)
      : null,
    commit: typeof valeur.meta?.githubCommitSha === "string" &&
        /^[A-Fa-f0-9]{7,64}$/.test(valeur.meta.githubCommitSha)
      ? valeur.meta.githubCommitSha.slice(0, 12)
      : null,
  };
}

export async function GET(request: Request) {
  const authorization = await requirePlatformPermission(request, "development.view");
  if ("response" in authorization) return authorization.response;
  if (!roleAutorisePermission(authorization.role, "vercel.view")) {
    return NextResponse.json({ error: "Accès aux déploiements Vercel refusé." }, { status: 403 });
  }

  const parsed = parametres.safeParse({
    project_id: new URL(request.url).searchParams.get("project_id"),
    connection_id: new URL(request.url).searchParams.get("connection_id") ?? undefined,
  });
  if (!parsed.success) {
    return NextResponse.json({ error: "Identifiant de projet Vercel invalide." }, { status: 400 });
  }

  const limite = await consommerLimiteFournisseur(
    "provider_deployments",
    request,
    authorization.email,
  );
  if (limite === "limitee") return reponseLimiteFournisseur();
  if (limite === "indisponible") return reponseLimiteFournisseurIndisponible();

  let connexion: Awaited<ReturnType<typeof lireIdentifiantsVercelPourProjet>>;
  try {
    connexion = await lireIdentifiantsVercelPourProjet(parsed.data.project_id, parsed.data.connection_id);
  } catch (error) {
    console.error("[mgs-development-deployments] Connexion Vercel illisible.", error);
    return NextResponse.json({ error: "La connexion Vercel du projet est indisponible." }, { status: 503 });
  }
  if (!connexion?.token) {
    return NextResponse.json({ error: "Projet Vercel introuvable ou non associé au Centre." }, { status: 404 });
  }
  const token = connexion.token;

  const url = new URL("https://api.vercel.com/v7/deployments");
  url.searchParams.set("projectId", parsed.data.project_id);
  url.searchParams.set("limit", String(LIMITE_DEPLOIEMENTS));
  const teamId = connexion.teamId;
  if (teamId) url.searchParams.set("teamId", teamId);

  try {
    const response = await fetch(url, {
      headers: { Authorization: "Bearer " + token },
      cache: "no-store",
      signal: AbortSignal.timeout(DELAI_REQUETE_MS),
    });
    if (!response.ok) {
      await response.body?.cancel();
      console.error("[mgs-development-deployments] Vercel refuse la liste.", response.status);
      return NextResponse.json({ error: "Les déploiements Vercel sont indisponibles." }, { status: 502 });
    }

    const payload = await lireJsonLimite(response) as { deployments?: unknown } | null;
    if (!payload || !Array.isArray(payload.deployments)) {
      return NextResponse.json({ error: "La liste des déploiements Vercel est illisible." }, { status: 502 });
    }

    const deployments = payload.deployments.flatMap((item) => {
      if (!item || typeof item !== "object") return [];
      const deployment = normaliserDeploiement(item as DeploiementVercel, parsed.data.project_id);
      return deployment ? [deployment] : [];
    });

    return NextResponse.json(
      { project_id: parsed.data.project_id, deployments },
      { headers: { "Cache-Control": "no-store, private" } },
    );
  } catch (error) {
    console.error("[mgs-development-deployments] Lecture Vercel impossible.", error);
    return NextResponse.json({ error: "Vercel est momentanément indisponible." }, { status: 503 });
  }
}
