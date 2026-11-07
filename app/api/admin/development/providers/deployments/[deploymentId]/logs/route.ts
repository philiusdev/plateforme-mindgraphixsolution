import { NextResponse } from "next/server";
import { z } from "zod";

import { roleAutorisePermission } from "@/lib/permissions-administration";
import { normaliserEvenementsBuild } from "@/lib/vercel-build-logs";
import { requirePlatformPermission } from "@/lib/platform-admin-auth";
import { lireIdentifiantsVercelPourProjet } from "@/lib/admin-provider-connections";
import {
  consommerLimiteFournisseur,
  reponseLimiteFournisseur,
  reponseLimiteFournisseurIndisponible,
} from "@/lib/admin-provider-rate-limit";

const parametres = z.object({
  project_id: z.string().trim().min(1).max(200).regex(/^[A-Za-z0-9_-]+$/),
  deployment_id: z.string().trim().min(1).max(200).regex(/^[A-Za-z0-9_.-]+$/),
  connection_id: z.string().uuid().optional(),
});

const LIMITE_REPONSE = 1_048_576;
const DELAI_REQUETE_MS = 8_000;

type DeploymentVercel = { uid?: unknown; id?: unknown; projectId?: unknown };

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

function urlVercel(chemin: string, teamId?: string): URL {
  const url = new URL(`https://api.vercel.com${chemin}`);
  if (teamId) url.searchParams.set("teamId", teamId);
  return url;
}

async function getVercel(url: URL, token: string): Promise<Response> {
  return fetch(url, {
    headers: { Authorization: "Bearer " + token },
    cache: "no-store",
    signal: AbortSignal.timeout(DELAI_REQUETE_MS),
  });
}

export async function GET(
  request: Request,
  context: { params: Promise<{ deploymentId: string }> },
) {
  const authorization = await requirePlatformPermission(request, "development.view");
  if ("response" in authorization) return authorization.response;
  if (!roleAutorisePermission(authorization.role, "vercel.view")) {
    return NextResponse.json({ error: "Accès aux logs Vercel refusé." }, { status: 403 });
  }

  const routeParams = await context.params;
  const parsed = parametres.safeParse({
    project_id: new URL(request.url).searchParams.get("project_id"),
    deployment_id: routeParams.deploymentId,
    connection_id: new URL(request.url).searchParams.get("connection_id") ?? undefined,
  });
  if (!parsed.success) {
    return NextResponse.json({ error: "Identifiant de projet ou de déploiement invalide." }, { status: 400 });
  }

  const limite = await consommerLimiteFournisseur(
    "provider_logs",
    request,
    authorization.email,
  );
  if (limite === "limitee") return reponseLimiteFournisseur();
  if (limite === "indisponible") return reponseLimiteFournisseurIndisponible();

  let connexion: Awaited<ReturnType<typeof lireIdentifiantsVercelPourProjet>>;
  try {
    connexion = await lireIdentifiantsVercelPourProjet(parsed.data.project_id, parsed.data.connection_id);
  } catch (error) {
    console.error("[mgs-development-deployment-logs] Connexion Vercel illisible.", error);
    return NextResponse.json({ error: "La connexion Vercel du projet est indisponible." }, { status: 503 });
  }
  if (!connexion?.token) {
    return NextResponse.json({ error: "Projet Vercel introuvable ou non associé au Centre." }, { status: 404 });
  }
  const token = connexion.token;
  const teamId = connexion.teamId ?? undefined;

  try {
    const deploymentUrl = urlVercel(
      `/v13/deployments/${encodeURIComponent(parsed.data.deployment_id)}`,
      teamId,
    );
    const deploymentResponse = await getVercel(deploymentUrl, token);
    if (deploymentResponse.status === 404) {
      await deploymentResponse.body?.cancel();
      return NextResponse.json({ error: "Déploiement introuvable." }, { status: 404 });
    }
    if (!deploymentResponse.ok) {
      await deploymentResponse.body?.cancel();
      console.error("[mgs-development-deployment-logs] Vérification Vercel refusée.", deploymentResponse.status);
      return NextResponse.json({ error: "Le déploiement n’a pas pu être vérifié." }, { status: 502 });
    }
    const deployment = await lireJsonLimite(deploymentResponse) as DeploymentVercel | null;
    const deploymentId = typeof deployment?.uid === "string"
      ? deployment.uid
      : typeof deployment?.id === "string" ? deployment.id : null;
    if (
      deploymentId !== parsed.data.deployment_id ||
      deployment?.projectId !== parsed.data.project_id
    ) {
      return NextResponse.json({ error: "Ce déploiement n’appartient pas au projet indiqué." }, { status: 404 });
    }

    const eventsUrl = urlVercel(
      `/v3/deployments/${encodeURIComponent(parsed.data.deployment_id)}/events`,
      teamId,
    );
    eventsUrl.searchParams.set("direction", "backward");
    eventsUrl.searchParams.set("follow", "0");
    eventsUrl.searchParams.set("limit", "100");
    eventsUrl.searchParams.set("builds", "1");
    eventsUrl.searchParams.set("delimiter", "0");
    const eventsResponse = await getVercel(eventsUrl, token);
    if (!eventsResponse.ok) {
      await eventsResponse.body?.cancel();
      console.error("[mgs-development-deployment-logs] Logs Vercel indisponibles.", eventsResponse.status);
      return NextResponse.json({ error: "Les logs de ce déploiement ne sont pas accessibles." }, { status: 502 });
    }

    const logs = normaliserEvenementsBuild(await lireJsonLimite(eventsResponse));
    if (!logs) {
      return NextResponse.json({ error: "Les logs Vercel sont illisibles ou trop volumineux." }, { status: 502 });
    }
    return NextResponse.json(
      { deployment_id: parsed.data.deployment_id, logs },
      { headers: { "Cache-Control": "no-store, private" } },
    );
  } catch (error) {
    console.error("[mgs-development-deployment-logs] Lecture impossible.", error);
    return NextResponse.json({ error: "Vercel est momentanément indisponible pour les logs." }, { status: 503 });
  }
}
