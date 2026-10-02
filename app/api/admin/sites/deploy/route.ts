import { createHash, timingSafeEqual } from "node:crypto";
import { NextResponse } from "next/server";
import { z } from "zod";

import { journaliserAction } from "@/lib/admin-journal";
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
  const supabaseAccessToken = process.env.SUPABASE_ACCESS_TOKEN?.trim();
  const supabaseUrl = process.env.NEXT_PUBLIC_SUPABASE_URL?.trim();
  const supabaseAnonKey = process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY?.trim();
  const serviceRoleKey = process.env.SUPABASE_SERVICE_ROLE_KEY?.trim();
  const templateParts = templateRepo?.split("/");
  const ready = Boolean(
    githubToken && githubOwner && templateParts?.length === 2 &&
    templateParts.every(Boolean) && vercelToken && supabaseAccessToken &&
    supabaseUrl && supabaseAnonKey && serviceRoleKey,
  );
  return {
    githubToken,
    githubOwner,
    templateOwner: templateParts?.[0],
    templateName: templateParts?.[1],
    vercelToken,
    vercelTeamId: process.env.MGS_VERCEL_TEAM_ID?.trim(),
    supabaseAccessToken,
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

async function ajouterRetourAuth(
  accessToken: string,
  supabaseUrl: string,
  siteUrl: string,
): Promise<void> {
  const projectRef = new URL(supabaseUrl).hostname.split(".")[0];
  if (!/^[a-z]{20}$/.test(projectRef)) {
    throw new Error("L’adresse Supabase partagée ne permet pas d’identifier le projet Auth.");
  }
  const endpoint = `${"https://api.supabase.com"}/v1/projects/${projectRef}/config/auth`;
  const headers = { Authorization: `Bearer ${accessToken}`, "Content-Type": "application/json" };
  const read = await fetch(endpoint, { headers, cache: "no-store" });
  const authConfig = await read.json().catch(() => null) as { uri_allow_list?: unknown } | null;
  if (!read.ok || typeof authConfig?.uri_allow_list !== "string") {
    console.error("[mgs-project-deploy] Cannot read Supabase Auth redirect configuration.", read.status);
    throw new Error("La liste des URL de retour Auth Supabase ne peut pas être lue.");
  }
  const exactRedirect = `${siteUrl}/**`;
  const current = authConfig.uri_allow_list.split(",").map((item) => item.trim()).filter(Boolean);
  if (current.includes(exactRedirect)) return;
  const update = await fetch(endpoint, {
    method: "PATCH",
    headers,
    body: JSON.stringify({ uri_allow_list: [...current, exactRedirect].join(",") }),
    cache: "no-store",
  });
  if (!update.ok) {
    console.error("[mgs-project-deploy] Cannot add Supabase Auth redirect.", update.status);
    throw new Error("Supabase Auth a refusé l’ajout de l’adresse exacte du nouveau site.");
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
      supabase_management_token: Boolean(config.supabaseAccessToken),
      shared_supabase_auth: Boolean(config.supabaseUrl && config.supabaseAnonKey && config.serviceRoleKey),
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
    !config.supabaseAccessToken || !config.supabaseUrl ||
    !config.supabaseAnonKey || !config.serviceRoleKey) {
    return NextResponse.json(
      { error: "La création automatique n’est pas configurée. Ajoutez les secrets GitHub, Vercel et Supabase Management sur le déploiement de la plateforme." },
      { status: 503 },
    );
  }

  const input = parsed.data;
  const admin = getAdminClient();
  const { data: credential, error: credentialError } = await admin
    .from("site_credentials")
    .select("secret_hash,site:sites(site_type,tenant:tenants(status))")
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

  const normalized = input.site_name.normalize("NFKD").replace(/\p{M}/gu, "")
    .toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-|-$/g, "")
    .replace(/-+$/g, "").slice(0, 50);
  if (!normalized) {
    return NextResponse.json({ error: "Le nom du site doit contenir au moins une lettre ou un chiffre." }, { status: 400 });
  }
  const repoName = normalized;
  const websiteUrl = `https://${repoName}.vercel.app`;
  const githubRepository = `${config.githubOwner}/${repoName}`;
  let repoCreated = false;
  let vercelProjectId: string | null = null;
  let conserverRessources = false;

  try {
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
      ["MGS_SITE_KEY", input.site_key, "encrypted"],
      ["MGS_SITE_SECRET", input.site_secret, "encrypted"],
      ["MGS_SITE_ADMIN_EMAILS", input.admin_email, "encrypted"],
      ["MGS_WEBSITE_URL", websiteUrl, "plain"],
      ["NEXT_PUBLIC_SITE_URL", websiteUrl, "plain"],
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

    try {
      await ajouterRetourAuth(config.supabaseAccessToken, config.supabaseUrl, websiteUrl);
    } catch (error) {
      const { error: erreurStatut } = await admin.from("sites")
        .update({ deployment_status: "error" })
        .eq("id", input.site_id);
      if (erreurStatut) {
        console.error("[mgs-project-deploy] Cannot save Auth redirect error status.", erreurStatut.message);
      }
      await journaliserAction(admin, authorization.email, {
        action: "projet_client_auth_a_configurer",
        cible: "sites",
        cible_id: input.site_id,
        avant: { deployment_status: "queued" },
        apres: { deployment_status: "error", github_repository: githubRepository, vercel_project_id: project.id },
        detail: { site_url: websiteUrl },
      });
      return NextResponse.json({
        ok: true,
        github_repository: `https://github.com/${githubRepository}`,
        vercel_project: `https://vercel.com/dashboard/projects/${project.id}`,
        website_url: websiteUrl,
        invitation_sent: false,
        auth_redirect_configured: false,
        warning: error instanceof Error ? error.message : "Le domaine doit être ajouté aux URL de retour Auth Supabase.",
      }, { status: 201, headers: { "cache-control": "no-store, private" } });
    }

    const { error: invitationError } = await admin.auth.admin.inviteUserByEmail(input.admin_email, {
      redirectTo: `${websiteUrl}/auth/callback?next=%2Fadmin`,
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
      auth_redirect_configured: true,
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
