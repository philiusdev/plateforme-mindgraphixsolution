import { createHash, timingSafeEqual } from "node:crypto";
import { NextResponse } from "next/server";
import { z } from "zod";

import { journaliserAction } from "@/lib/admin-journal";
import { nomProjetSite } from "@/lib/site-naming";
import { requirePlatformAdmin } from "@/lib/platform-admin-auth";
import { getAdminClient } from "@/lib/supabase-admin";

const payloadSchema = z.object({
  site_id: z.string().uuid(),
  site_key: z.string().regex(/^mgs_[A-Za-z0-9_-]{16,64}$/),
  site_secret: z.string().min(32).max(128),
  site_name: z.string().trim().min(2).max(120),
  admin_email: z.string().trim().toLowerCase().email().max(254),
});

const API_GITHUB = "https://api.github.com";
const API_VERCEL = "https://api.vercel.com";
const PLATEFORME_URL = "https://plateforme-mindgraphixsolution.vercel.app";

function configuration() {
  const githubToken = process.env.MGS_GITHUB_TOKEN?.trim();
  const githubOwner = process.env.MGS_GITHUB_OWNER?.trim();
  const templateRepo = process.env.MGS_GITHUB_TEMPLATE_REPO?.trim();
  const vercelToken = process.env.MGS_VERCEL_TOKEN?.trim();
  const supabaseUrl = process.env.NEXT_PUBLIC_SUPABASE_URL?.trim();
  const supabaseAnonKey = process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY?.trim();
  const serviceRoleKey = process.env.SUPABASE_SERVICE_ROLE_KEY?.trim();
  const templateParts = templateRepo?.split("/");
  const ready = Boolean(
    githubToken && githubOwner && templateParts?.length === 2 &&
    templateParts.every(Boolean) && vercelToken &&
    supabaseUrl && supabaseAnonKey && serviceRoleKey,
  );
  return {
    githubToken,
    githubOwner,
    templateOwner: templateParts?.[0],
    templateName: templateParts?.[1],
    vercelToken,
    vercelTeamId: process.env.MGS_VERCEL_TEAM_ID?.trim(),
    supabaseUrl,
    supabaseAnonKey,
    serviceRoleKey,
    ready,
  };
}

async function githubRequest<T>(path: string, token: string, init?: RequestInit): Promise<T> {
  const response = await fetch(`${API_GITHUB}${path}`, {
    ...init,
    headers: {
      Accept: "application/vnd.github+json",
      Authorization: `Bearer ${token}`,
      "X-GitHub-Api-Version": "2022-11-28",
      ...(init?.body ? { "Content-Type": "application/json" } : {}),
      ...init?.headers,
    },
    cache: "no-store",
  });
  const data = await response.json().catch(() => null) as { message?: string } | null;
  if (!response.ok) {
    const message = response.status === 422
      ? "Le dépôt GitHub existe déjà ou le dépôt modèle n’est pas configuré comme modèle."
      : response.status === 404
        ? "Le dépôt modèle ou le propriétaire GitHub est introuvable pour ce jeton."
        : "GitHub n’a pas accepté la création du dépôt.";
    console.error("[mgs-project-deploy] GitHub API refused request.", response.status, data?.message);
    throw new Error(message);
  }
  return data as T;
}

async function vercelRequest<T>(
  path: string,
  token: string,
  teamId: string | undefined,
  init?: RequestInit,
): Promise<T> {
  const url = new URL(path, API_VERCEL);
  if (teamId) url.searchParams.set("teamId", teamId);
  const response = await fetch(url, {
    ...init,
    headers: {
      Authorization: `Bearer ${token}`,
      ...(init?.body ? { "Content-Type": "application/json" } : {}),
      ...init?.headers,
    },
    cache: "no-store",
  });
  const data = await response.json().catch(() => null) as { error?: { message?: string } } | null;
  if (!response.ok) {
    console.error("[mgs-project-deploy] Vercel API refused request.", response.status, data?.error?.message);
    throw new Error(response.status === 409
      ? "Le nom de projet Vercel est déjà utilisé."
      : "Vercel n’a pas accepté la création du projet. Vérifiez l’intégration GitHub et les accès du jeton.");
  }
  return data as T;
}

async function verifierModeleConnecteur(owner: string, repo: string, token: string) {
  type EntreeGitHub = { name: string; type: "dir" | "file" };
  const [racine, routes, composants, bibliotheques, pageAdmin] = await Promise.all([
    githubRequest<EntreeGitHub[]>(`/repos/${owner}/${repo}/contents/templates/next-generic`, token),
    githubRequest<EntreeGitHub[]>(`/repos/${owner}/${repo}/contents/templates/next-generic/app/api/agency`, token),
    githubRequest<EntreeGitHub[]>(`/repos/${owner}/${repo}/contents/templates/next-generic/components/agency`, token),
    githubRequest<EntreeGitHub[]>(`/repos/${owner}/${repo}/contents/templates/next-generic/lib/agency`, token),
    githubRequest<EntreeGitHub>(`/repos/${owner}/${repo}/contents/templates/next-generic/app/admin/page.tsx`, token),
  ]);

  const racineValide = Array.isArray(racine) &&
    ["app", "components", "lib", "package.json"].every((nom) => racine.some((entree) => entree.name === nom));
  if (
    !racineValide ||
    !Array.isArray(routes) || routes.length === 0 ||
    !Array.isArray(composants) || composants.length === 0 ||
    !Array.isArray(bibliotheques) || bibliotheques.length === 0 ||
    pageAdmin?.type !== "file"
  ) {
    throw new Error(
      "Le dépôt modèle ne contient pas le connecteur d’agence complet (API, interface et page d’administration). Synchronisez templates/next-generic puis réessayez.",
    );
  }
}

export async function GET(request: Request) {
  const authorization = await requirePlatformAdmin(request, "lecture");
  if ("response" in authorization) return authorization.response;
  const config = configuration();
  return NextResponse.json({
    ready: config.ready,
    checks: {
      github_token: Boolean(config.githubToken),
      github_owner: Boolean(config.githubOwner),
      github_template: Boolean(config.templateOwner && config.templateName),
      vercel_token: Boolean(config.vercelToken),
      shared_supabase_auth: Boolean(config.supabaseUrl && config.supabaseAnonKey && config.serviceRoleKey),
      shared_auth_callback: true,
    },
  }, { headers: { "cache-control": "no-store" } });
}

export async function POST(request: Request) {
  const authorization = await requirePlatformAdmin(request, "admin");
  if ("response" in authorization) return authorization.response;
  const parsed = payloadSchema.safeParse(await request.json().catch(() => null));
  if (!parsed.success) {
    return NextResponse.json({ error: "Informations de site ou d’administrateur invalides." }, { status: 400 });
  }
  const config = configuration();
  if (!config.ready || !config.githubToken || !config.githubOwner ||
    !config.templateOwner || !config.templateName || !config.vercelToken ||
    !config.supabaseUrl || !config.supabaseAnonKey || !config.serviceRoleKey) {
    return NextResponse.json(
      { error: "La création automatique n’est pas configurée. Ajoutez les secrets GitHub et Vercel sur le déploiement de la plateforme." },
      { status: 503 },
    );
  }

  const input = parsed.data;
  const admin = getAdminClient();
  const { data: credential, error: credentialError } = await admin
    .from("site_credentials")
    .select("secret_hash,site:sites(site_type,url,github_repository,vercel_project_id,deployment_status,tenant:tenants(status))")
    .eq("site_id", input.site_id)
    .eq("key_id", input.site_key)
    .is("revoked_at", null)
    .maybeSingle();
  if (credentialError) {
    console.error("[mgs-project-deploy] Cannot validate site key.", credentialError.message);
    return NextResponse.json({ error: "Les identifiants du site ne peuvent pas être vérifiés." }, { status: 503 });
  }
  const submittedHash = createHash("sha256").update(input.site_secret).digest();
  const storedHash = typeof credential?.secret_hash === "string"
    ? Buffer.from(credential.secret_hash, "hex")
    : Buffer.alloc(0);
  if (submittedHash.length !== storedHash.length || !timingSafeEqual(submittedHash, storedHash)) {
    return NextResponse.json({ error: "Les identifiants du site sont invalides ou ont été renouvelés." }, { status: 403 });
  }
  const linkedSite = Array.isArray(credential?.site) ? credential.site[0] : credential?.site;
  const tenant = Array.isArray(linkedSite?.tenant) ? linkedSite.tenant[0] : linkedSite?.tenant;
  if (!linkedSite || tenant?.status === "suspended") {
    return NextResponse.json({ error: "Ce site n’existe plus ou son espace client est suspendu." }, { status: 409 });
  }
  if (linkedSite.site_type === "application") {
    return NextResponse.json(
      { error: "Le gabarit Next.js ne crée pas une application mobile. Utilisez un gabarit mobile dédié pour ce type de site." },
      { status: 409 },
    );
  }

  const normalized = nomProjetSite(input.site_name);
  if (!normalized) {
    return NextResponse.json({ error: "Le nom du site doit contenir au moins une lettre ou un chiffre." }, { status: 400 });
  }
  const repoName = normalized;
  const websiteUrl = `https://${repoName}.vercel.app`;
  const githubRepository = `${config.githubOwner}/${repoName}`;
  if (
    linkedSite.github_repository === githubRepository &&
    typeof linkedSite.vercel_project_id === "string" &&
    linkedSite.url === websiteUrl
  ) {
    return NextResponse.json({
      ok: true,
      already_configured: true,
      github_repository: `https://github.com/${githubRepository}`,
      vercel_project: `https://vercel.com/dashboard/projects/${linkedSite.vercel_project_id}`,
      website_url: websiteUrl,
      invitation_sent: false,
    }, { headers: { "cache-control": "no-store, private" } });
  }
  let repoCreated = false;
  let vercelProjectId: string | null = null;
  let conserverRessources = false;

  try {
    await verifierModeleConnecteur(config.templateOwner, config.templateName, config.githubToken);
    await githubRequest(
      `/repos/${config.templateOwner}/${config.templateName}`,
      config.githubToken,
      { method: "PATCH", body: JSON.stringify({ is_template: true }) },
    );
    await githubRequest(
      `/repos/${config.templateOwner}/${config.templateName}/generate`,
      config.githubToken,
      {
        method: "POST",
        body: JSON.stringify({
          owner: config.githubOwner,
          name: repoName,
          description: `Site client ${input.site_name} — connecteur MindGraphixSolution`,
          private: true,
          include_all_branches: false,
        }),
      },
    );
    repoCreated = true;

    const sharedTargets = ["production", "preview", "development"];
    const environmentVariables = [
      ["MGS_PLATFORM_URL", PLATEFORME_URL, "plain"],
      ["MGS_SITE_ID", input.site_id, "plain"],
      ["MGS_SITE_KEY", input.site_key, "encrypted"],
      ["MGS_SITE_SECRET", input.site_secret, "encrypted"],
      ["MGS_SITE_ADMIN_EMAILS", input.admin_email, "encrypted"],
      ["MGS_WEBSITE_URL", websiteUrl, "plain"],
      ["MGS_TEMPLATE_VERSION", "1.0.0", "plain"],
      ["NEXT_PUBLIC_SUPABASE_URL", config.supabaseUrl, "plain"],
      ["NEXT_PUBLIC_SUPABASE_ANON_KEY", config.supabaseAnonKey, "encrypted"],
    ].map(([key, value, type]) => ({ key, value, type, target: sharedTargets }));
    const projectQuery = new URLSearchParams();
    if (config.vercelTeamId) projectQuery.set("teamId", config.vercelTeamId);
    const projectPath = `/v11/projects${projectQuery.size ? `?${projectQuery}` : ""}`;
    const project = await vercelRequest<{ id?: string; name?: string }>(
      projectPath,
      config.vercelToken,
      undefined,
      {
        method: "POST",
        body: JSON.stringify({
          name: repoName,
          framework: "nextjs",
          rootDirectory: "templates/next-generic",
          gitRepository: { type: "github", repo: githubRepository },
          environmentVariables,
        }),
      },
    );
    if (!project.id) throw new Error("Vercel n’a pas confirmé l’identifiant du projet.");
    vercelProjectId = project.id;

    const { data: savedSite, error: updateError } = await admin
      .from("sites")
      .update({
        url: websiteUrl,
        github_repository: githubRepository,
        vercel_project_id: project.id,
        deployment_status: "queued",
      })
      .eq("id", input.site_id)
      .select("id")
      .maybeSingle();
    if (updateError || !savedSite) {
      console.error("[mgs-project-deploy] Cannot save project references.", updateError?.message);
      throw new Error("Le projet est créé, mais ses références ne peuvent pas être enregistrées dans le tableau de bord.");
    }
    conserverRessources = true;

    const { error: invitationError } = await admin.auth.admin.inviteUserByEmail(input.admin_email, {
      redirectTo: `${PLATEFORME_URL}/auth/site-callback?site_id=${encodeURIComponent(input.site_id)}`,
    });
    const invitationSent = !invitationError;
    if (invitationError && !/already registered|already exists|already been registered/i.test(invitationError.message)) {
      console.error("[mgs-project-deploy] Admin invitation could not be sent.", invitationError.message);
    }

    await journaliserAction(admin, authorization.email, {
      action: "projet_client_deploye",
      cible: "sites",
      cible_id: input.site_id,
      avant: null,
      apres: { github_repository: githubRepository, vercel_project_id: project.id, url: websiteUrl, deployment_status: "queued" },
      detail: { admin_email: input.admin_email, invitation_sent: invitationSent },
    });

    return NextResponse.json({
      ok: true,
      github_repository: `https://github.com/${githubRepository}`,
      vercel_project: `https://vercel.com/dashboard/projects/${project.id}`,
      website_url: websiteUrl,
      invitation_sent: invitationSent,
    }, { status: 201, headers: { "cache-control": "no-store, private" } });
  } catch (error) {
    if (vercelProjectId && !conserverRessources) {
      try {
        const projectPath = `/v9/projects/${encodeURIComponent(vercelProjectId)}`;
        await vercelRequest(projectPath, config.vercelToken, config.vercelTeamId, { method: "DELETE" });
      } catch (cleanupError) {
        console.error("[mgs-project-deploy] Vercel cleanup failed after setup error.", cleanupError);
      }
    }
    if (repoCreated && !conserverRessources) {
      try {
        await githubRequest(`/repos/${githubRepository}`, config.githubToken, { method: "DELETE" });
      } catch (cleanupError) {
        console.error("[mgs-project-deploy] GitHub cleanup failed after setup error.", cleanupError);
      }
    }
    const message = error instanceof Error ? error.message : "Le nouveau projet n’a pas pu être créé.";
    return NextResponse.json({ error: message }, { status: 502 });
  }
}
