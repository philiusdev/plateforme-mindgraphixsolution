import { NextResponse } from "next/server";
import { z } from "zod";

import { roleAutorisePermission } from "@/lib/permissions-administration";
import { requirePlatformPermission } from "@/lib/platform-admin-auth";
import { getAdminClient } from "@/lib/supabase-admin";
import { lireIdentifiantsFournisseurSite } from "@/lib/admin-provider-connections";
import { normaliserEvenementsBuild } from "@/lib/vercel-build-logs";

const parametres = z.object({
  site_id: z.string().uuid(),
  deployment_id: z.string().min(1).max(200).regex(/^[A-Za-z0-9_.-]+$/),
});
const DELAI_REQUETE_MS = 8_000;
const DEPLOIS_MAX = 10;
const EVENEMENTS_MAX = 100;
const TAILLE_REPONSE_MAX = 1_048_576;

type Deploiement = { uid?: unknown; id?: unknown; projectId?: unknown; url?: unknown };

async function lireJsonLimite(response: Response): Promise<unknown | null> {
  const tailleAnnoncee = Number(response.headers.get("content-length"));
  if (Number.isFinite(tailleAnnoncee) && tailleAnnoncee > TAILLE_REPONSE_MAX) {
    await response.body?.cancel();
    return null;
  }

  const lecteur = response.body?.getReader();
  if (!lecteur) return null;
  const morceaux: Uint8Array[] = [];
  let taille = 0;

  while (true) {
    const { done, value } = await lecteur.read();
    if (done) break;
    taille += value.byteLength;
    if (taille > TAILLE_REPONSE_MAX) {
      await lecteur.cancel();
      return null;
    }
    morceaux.push(value);
  }

  try {
    const contenu = Buffer.concat(morceaux.map((morceau) => Buffer.from(morceau)));
    return JSON.parse(new TextDecoder("utf-8", { fatal: true }).decode(contenu)) as unknown;
  } catch {
    return null;
  }
}

export async function GET(
  request: Request,
  { params }: { params: Promise<{ deploymentId: string }> },
) {
  const authorization = await requirePlatformPermission(request, "development.view");
  if ("response" in authorization) return authorization.response;
  if (!roleAutorisePermission(authorization.role, "vercel.view")) {
    return NextResponse.json({ error: "Accès aux journaux Vercel refusé." }, { status: 403 });
  }

  const routeParams = await params;
  const url = new URL(request.url);
  const parsed = parametres.safeParse({
    site_id: url.searchParams.get("site_id"),
    deployment_id: routeParams.deploymentId,
  });
  if (!parsed.success) {
    return NextResponse.json({ error: "Identifiant de site ou de déploiement invalide." }, { status: 400 });
  }

  const { data: site, error } = await getAdminClient()
    .from("sites")
    .select("vercel_project_id")
    .eq("id", parsed.data.site_id)
    .maybeSingle();
  if (error) {
    console.error("[mgs-vercel-logs] Lecture du projet impossible.", error.message);
    return NextResponse.json({ error: "Le projet du site est indisponible." }, { status: 503 });
  }
  if (!site) return NextResponse.json({ error: "Site introuvable." }, { status: 404 });
  if (typeof site.vercel_project_id !== "string" || !site.vercel_project_id) {
    return NextResponse.json({ error: "Aucun projet Vercel n’est associé à ce site." }, { status: 409 });
  }

  let connexion: Awaited<ReturnType<typeof lireIdentifiantsFournisseurSite>>;
  try {
    connexion = await lireIdentifiantsFournisseurSite(parsed.data.site_id, "vercel");
  } catch (error) {
    console.error("[mgs-vercel-logs] Connexion Vercel illisible.", error);
    return NextResponse.json({ error: "La connexion Vercel du site est indisponible." }, { status: 503 });
  }
  if (!connexion?.token) {
    return NextResponse.json({ error: "L’intégration Vercel n’est pas configurée côté serveur." }, { status: 503 });
  }

  const token = connexion.token;
  const teamId = connexion.teamId;
  const deploymentsUrl = new URL("https://api.vercel.com/v6/deployments");
  deploymentsUrl.searchParams.set("projectId", site.vercel_project_id);
  deploymentsUrl.searchParams.set("limit", String(DEPLOIS_MAX));
  if (teamId) deploymentsUrl.searchParams.set("teamId", teamId);

  try {
    const deploymentsResponse = await fetch(deploymentsUrl, {
      headers: { Authorization: `Bearer ${token}` },
      cache: "no-store",
      signal: AbortSignal.timeout(DELAI_REQUETE_MS),
    });
    if (!deploymentsResponse.ok) {
      await deploymentsResponse.body?.cancel();
      console.error("[mgs-vercel-logs] Vercel refuse la liste des déploiements.", deploymentsResponse.status);
      return NextResponse.json({ error: "Les déploiements du projet ne peuvent pas être vérifiés." }, { status: 503 });
    }

    const liste = await lireJsonLimite(deploymentsResponse) as { deployments?: unknown } | null;
    if (!liste || !Array.isArray(liste.deployments)) {
      return NextResponse.json({ error: "La liste des déploiements Vercel est illisible." }, { status: 503 });
    }

    let deployment = (liste.deployments as Deploiement[]).find((entree) =>
      entree.uid === parsed.data.deployment_id,
    ) ?? null;
    const verifieParProjet = deployment !== null;
    if (!deployment) {
      const detailUrl = new URL(
        `https://api.vercel.com/v13/deployments/${encodeURIComponent(parsed.data.deployment_id)}`,
      );
      if (teamId) detailUrl.searchParams.set("teamId", teamId);
      const detailResponse = await fetch(detailUrl, {
        headers: { Authorization: `Bearer ${token}` },
        cache: "no-store",
        signal: AbortSignal.timeout(DELAI_REQUETE_MS),
      });
      if (detailResponse.status === 404) {
        await detailResponse.body?.cancel();
        return NextResponse.json({ error: "Déploiement introuvable pour ce site." }, { status: 404 });
      }
      if (!detailResponse.ok) {
        await detailResponse.body?.cancel();
        console.error("[mgs-vercel-logs] Vercel refuse la lecture du déploiement.", detailResponse.status);
        return NextResponse.json({ error: "Le déploiement ne peut pas être vérifié." }, { status: 503 });
      }
      deployment = await lireJsonLimite(detailResponse) as Deploiement | null;
    }
    const identifiantVercel = typeof deployment?.uid === "string"
      ? deployment.uid
      : typeof deployment?.id === "string" ? deployment.id : null;
    if (
      !deployment ||
      identifiantVercel !== parsed.data.deployment_id ||
      (!verifieParProjet && deployment.projectId !== site.vercel_project_id)
    ) {
      return NextResponse.json({ error: "Ce déploiement n’appartient pas au projet du site." }, { status: 404 });
    }

    const eventsUrl = new URL(
      `https://api.vercel.com/v3/deployments/${encodeURIComponent(identifiantVercel)}/events`,
    );
    eventsUrl.searchParams.set("direction", "backward");
    eventsUrl.searchParams.set("follow", "0");
    eventsUrl.searchParams.set("limit", String(EVENEMENTS_MAX));
    eventsUrl.searchParams.set("builds", "1");
    eventsUrl.searchParams.set("delimiter", "0");
    if (teamId) eventsUrl.searchParams.set("teamId", teamId);

    const eventsResponse = await fetch(eventsUrl, {
      headers: { Authorization: `Bearer ${token}` },
      cache: "no-store",
      signal: AbortSignal.timeout(DELAI_REQUETE_MS),
    });
    if (!eventsResponse.ok) {
      await eventsResponse.body?.cancel();
      console.error("[mgs-vercel-logs] Vercel refuse la lecture des événements.", eventsResponse.status);
      return NextResponse.json({ error: "Les logs de ce déploiement ne sont pas accessibles." }, { status: 502 });
    }

    const logs = normaliserEvenementsBuild(await lireJsonLimite(eventsResponse));
    if (!logs) {
      return NextResponse.json({ error: "La réponse des logs Vercel est illisible ou trop volumineuse." }, { status: 502 });
    }

    return NextResponse.json(
      { deployment_id: identifiantVercel, logs, limit: 50 },
      { headers: { "Cache-Control": "no-store, private" } },
    );
  } catch (cause) {
    console.error("[mgs-vercel-logs] Lecture des logs impossible.", cause);
    return NextResponse.json({ error: "Vercel est momentanément indisponible pour les logs." }, { status: 503 });
  }
}
