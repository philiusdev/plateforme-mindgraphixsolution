import { NextResponse } from "next/server";
import { z } from "zod";

import { requirePlatformPermission } from "@/lib/platform-admin-auth";
import { getAdminClient } from "@/lib/supabase-admin";
import { lireIdentifiantsFournisseurSite } from "@/lib/admin-provider-connections";

/**
 * Etat de déploiement d'un site, relu à la demande par le modal de
 * provisionnement.
 *
 * Le webhook Vercel reste la source qui fait autorité, mais il dépend d'une
 * configuration externe. Cette route donne au navigateur un état frais sans
 * attendre le webhook : elle interroge Vercel uniquement tant que le site est
 * « queued », et enregistre le résultat pour que le tableau de bord le voie
 * aussi. Une fois le site prêt ou en erreur, elle répond depuis la base.
 */

const paramsSchema = z.object({ siteId: z.string().uuid() });
const DELAI_VERCEL_MS = 8_000;

type EtatDeploiement = "queued" | "ready" | "error";

type SiteStatut = {
  id: string;
  name: string;
  url: string | null;
  github_repository: string | null;
  vercel_project_id: string | null;
  deployment_status: string | null;
  deployment_id: string | null;
  deployment_updated_at: string | null;
};

type DeploiementVercel = {
  id?: unknown;
  uid?: unknown;
  url?: unknown;
  readyState?: unknown;
  state?: unknown;
  createdAt?: unknown;
};

function normaliserEtat(value: unknown): EtatDeploiement | null {
  if (typeof value !== "string") return null;
  switch (value.toUpperCase()) {
    case "QUEUED":
    case "INITIALIZING":
    case "BUILDING":
      return "queued";
    case "READY":
      return "ready";
    case "ERROR":
    case "CANCELED":
      return "error";
    default:
      return null;
  }
}

function identifiantDeploiement(deploiement: DeploiementVercel): string | null {
  if (typeof deploiement.id === "string") return deploiement.id;
  if (typeof deploiement.uid === "string") return deploiement.uid;
  return null;
}

async function lireDeploiementVercel(
  token: string,
  teamId: string | undefined,
  projetId: string,
  deploiementId: string | null,
): Promise<DeploiementVercel | null> {
  if (deploiementId) {
    const url = new URL(`https://api.vercel.com/v13/deployments/${encodeURIComponent(deploiementId)}`);
    if (teamId) url.searchParams.set("teamId", teamId);
    const response = await fetch(url, {
      headers: { Authorization: `Bearer ${token}` },
      cache: "no-store",
      signal: AbortSignal.timeout(DELAI_VERCEL_MS),
    });
    if (response.ok) {
      return await response.json().catch(() => null) as DeploiementVercel | null;
    }
    await response.body?.cancel();
  }

  const url = new URL("https://api.vercel.com/v6/deployments");
  url.searchParams.set("projectId", projetId);
  url.searchParams.set("limit", "5");
  url.searchParams.set("target", "production");
  if (teamId) url.searchParams.set("teamId", teamId);
  const response = await fetch(url, {
    headers: { Authorization: `Bearer ${token}` },
    cache: "no-store",
    signal: AbortSignal.timeout(DELAI_VERCEL_MS),
  });
  if (!response.ok) {
    await response.body?.cancel();
    return null;
  }
  const data = await response.json().catch(() => null) as { deployments?: unknown } | null;
  const liste = Array.isArray(data?.deployments) ? data.deployments : [];
  return (liste[0] as DeploiementVercel | undefined) ?? null;
}

function etatConnu(value: string | null): EtatDeploiement | null {
  return value === "queued" || value === "ready" || value === "error" ? value : null;
}

export async function GET(
  request: Request,
  context: { params: Promise<{ siteId: string }> },
) {
  const authorization = await requirePlatformPermission(request, "sites.view");
  if ("response" in authorization) return authorization.response;

  const parsed = paramsSchema.safeParse(await context.params);
  if (!parsed.success) {
    return NextResponse.json({ error: "Identifiant de site invalide." }, { status: 400 });
  }

  const admin = getAdminClient();
  const { data, error } = await admin
    .from("sites")
    .select("id,name,url,github_repository,vercel_project_id,deployment_status,deployment_id,deployment_updated_at")
    .eq("id", parsed.data.siteId)
    .maybeSingle();
  if (error) {
    console.error("[mgs-site-status] Lecture du site impossible.", error.message);
    return NextResponse.json({ error: "L’état du site est momentanément indisponible." }, { status: 503 });
  }
  const site = data as SiteStatut | null;
  if (!site) return NextResponse.json({ error: "Site introuvable." }, { status: 404 });

  let connexion: Awaited<ReturnType<typeof lireIdentifiantsFournisseurSite>>;
  try {
    connexion = await lireIdentifiantsFournisseurSite(site.id, "vercel");
  } catch (error) {
    console.error("[mgs-site-status] Connexion Vercel illisible.", error);
    return NextResponse.json({ error: "La connexion Vercel du site est indisponible." }, { status: 503 });
  }
  const token = connexion?.token ?? null;
  const teamId = connexion?.teamId ?? null;
  const etatInitial = etatConnu(site.deployment_status);
  let etat = etatInitial;
  let deploymentId = site.deployment_id;
  let deploymentUrl = site.url;
  let source = "base";
  let synchronise = false;

  if (token && site.vercel_project_id && etatInitial !== "ready" && etatInitial !== "error") {
    try {
      const deploiement = await lireDeploiementVercel(
        token,
        teamId ?? undefined,
        site.vercel_project_id,
        site.deployment_id,
      );
      if (deploiement) {
        const etatVercel = normaliserEtat(deploiement.readyState ?? deploiement.state);
        const idVercel = identifiantDeploiement(deploiement);
        if (etatVercel) {
          etat = etatVercel;
          source = "vercel";
        }
        if (idVercel) deploymentId = idVercel;
        if (
          typeof deploiement.url === "string" &&
          /^[a-z0-9.-]+$/i.test(deploiement.url)
        ) {
          deploymentUrl = `https://${deploiement.url}`;
        }

        if (etatVercel && etatVercel !== etatInitial) {
          const dateEvenement = typeof deploiement.createdAt === "number" &&
            Number.isSafeInteger(deploiement.createdAt) &&
            Number.isFinite(new Date(deploiement.createdAt).getTime())
            ? new Date(deploiement.createdAt).toISOString()
            : new Date().toISOString();
          let requete = admin
            .from("sites")
            .update({
              deployment_status: etatVercel,
              ...(idVercel ? { deployment_id: idVercel } : {}),
              deployment_updated_at: dateEvenement,
            })
            .eq("id", site.id);
          requete = etatInitial === null
            ? requete.is("deployment_status", null)
            : requete.eq("deployment_status", etatInitial);
          const { error: erreurMaj } = await requete;
          if (erreurMaj) {
            console.error("[mgs-site-status] Enregistrement de l’état Vercel impossible.", erreurMaj.message);
          } else {
            synchronise = true;
          }
        }
      }
    } catch (cause) {
      console.error("[mgs-site-status] Vercel indisponible pour cet état.", cause);
    }
  }

  return NextResponse.json(
    {
      ok: true,
      site_id: site.id,
      name: site.name,
      website_url: site.url,
      github_repository: site.github_repository
        ? `https://github.com/${site.github_repository}`
        : null,
      vercel_project_id: site.vercel_project_id,
      deployment_status: etat,
      deployment_id: deploymentId,
      deployment_url: deploymentUrl,
      deployment_updated_at: site.deployment_updated_at,
      vercel_configured: Boolean(token && site.vercel_project_id),
      source,
      synchronise,
      checked_at: new Date().toISOString(),
    },
    { headers: { "cache-control": "no-store, private" } },
  );
}
