import { createHash, timingSafeEqual } from "node:crypto";
import { NextResponse } from "next/server";
import { z } from "zod";

import { exigerReauthentification } from "@/lib/admin-step-up-http";
import { journaliserAction } from "@/lib/admin-journal";
import { resoudreIdentites } from "@/lib/admin-membres-cache";
import { TYPES_SITE, type TypeSite } from "@/lib/agency-shared-contract";
import { roleAutorisePermission } from "@/lib/permissions-administration";
import { nomProjetSite } from "@/lib/site-naming";
import { adresseCompatibleAvecProjet } from "@/lib/site-provision-policy";
import { requirePlatformPermission } from "@/lib/platform-admin-auth";
import { configurationPersonnelleSite, type ConfigurationPersonnelle } from "@/lib/comptes-fournisseurs";
import { getAdminClient } from "@/lib/supabase-admin";
import { renouvelerIdentifiantsSite } from "@/lib/site-credentials";
import { lireSiteSuspended } from "@/lib/vercel-suspension";

/**
 * Creation immediate : le provisionneur vient de creer le site et possede donc
 * le secret en clair, qu'il renvoie avec la demande.
 */
const payloadSchema = z.object({
  site_id: z.string().uuid(),
  site_key: z.string().regex(/^mgs_[A-Za-z0-9_-]{16,64}$/),
  site_secret: z.string().min(32).max(128),
  site_name: z.string().trim().min(2).max(120),
  admin_email: z.string().trim().toLowerCase().email().max(254),
});

/**
 * Reprise d'un deploiement interrompu.
 *
 * ---------------------------------------------------------------------------
 * POURQUOI ELLE EXISTE
 * ---------------------------------------------------------------------------
 * La creation immediate ne vit que le temps d'un ecran : le secret n'est
 * renvoye qu'une fois, et la base n'en garde que l'empreinte. Un client cree
 * depuis un navigateur qui s'est ferme entre la provision et la creation du
 * projet Vercel se retrouvait donc sans aucun moyen de finir — « Renouveler les
 * cles » donnait bien de nouvelles cles, mais rien ne pouvait les passer a la
 * route de deploiement.
 *
 * La reprise passe donc par la rotation : elle renouvaille les identifiants
 * cote serveur et deploie ces cles-la. Cela ne coute un secret a personne que
 * parce que le site n'a JAMAIS ete configure — un projet existant est refuse,
 * sinon la reprise reecrirait les variables d'un projet deja en service.
 */
const repriseSchema = z.object({
  site_id: z.string().uuid(),
  reprise: z.literal(true),
});

/** Le site tel que la route a besoin de le lire pour deployer ou reprendre. */
type SiteLie = {
  id: string;
  name: string;
  site_type: string;
  url: string | null;
  github_repository: string | null;
  vercel_project_id: string | null;
  deployment_status: string | null;
  archived_at: string | null;
  tenant: { id: string; status: string } | { id: string; status: string }[] | null;
};

/** Le meme site, la jointure ramenee a une ligne. */
type SiteTenu = Omit<SiteLie, "tenant"> & { tenant: { id: string; status: string } | null };

/** Ce que la creation rend a l'ecran, quel que soit le chemin qui l'a appelee. */
export type ProjetCree = {
  github_repository: string;
  vercel_project: string | null;
  website_url: string | null;
  invitation_sent: boolean;
  client_user_id: string | null;
  deployment_status: "queued" | null;
  deployment_id: string | null;
  avertissement: string | null;
};

const API_GITHUB = "https://api.github.com";
const API_VERCEL = "https://api.vercel.com";
export const PLATEFORME_URL = "https://plateforme-mindgraphixsolution.vercel.app";

/**
 * Les acces de creation. Sans argument : comptes de la plateforme. Avec les
 * comptes personnels d'un administrateur : le depot est publie sur son compte
 * GitHub et le projet deploye sur son compte (ou equipe) Vercel. Le modele, la
 * base Supabase et l'adresse de la plateforme restent communs. Un compte
 * GitHub personnel sans compte Vercel personnel ne retombe pas sur le Vercel
 * de la plateforme : celui-ci ne verrait pas le depot.
 */
export function configuration(personnelle?: ConfigurationPersonnelle | null) {
  const githubToken = personnelle ? personnelle.github.token : process.env.MGS_GITHUB_TOKEN?.trim();
  const githubOwner = personnelle ? personnelle.github.compte.account_login : process.env.MGS_GITHUB_OWNER?.trim();
  const templateRepo = process.env.MGS_GITHUB_TEMPLATE_REPO?.trim();
  const vercelToken = personnelle ? personnelle.vercel?.token : process.env.MGS_VERCEL_TOKEN?.trim();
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
    vercelTeamId: personnelle
      ? personnelle.vercel?.compte.team_id ?? undefined
      : process.env.MGS_VERCEL_TEAM_ID?.trim(),
    compteGithubId: personnelle?.github.compte.id,
    compteVercelId: personnelle?.vercel?.compte.id,
    supabaseUrl,
    supabaseAnonKey,
    serviceRoleKey,
    ready,
  };
}

type Configuration = ReturnType<typeof configuration>;

export type ConfigurationGithubPrete = Pick<
  Configuration,
  "githubToken" | "githubOwner" | "templateOwner" | "templateName" | "compteGithubId" | "compteVercelId"
> & {
  githubToken: string;
  githubOwner: string;
  templateOwner: string;
  templateName: string;
};

/**
 * La meme configuration, une fois les secrets verifies.
 *
 * La lecture des secrets est la seule chose qui rend la creation possible, et le
 * controle vivait dans le `POST`. Le parametre de `creerProjet` est lui declare
 * ailleurs, donc la preuve que le secret existe doit voyager avec lui : sans ce
 * type, chaque appel GitHub ou Vercel porterait un `string | undefined` que rien
 * ne garantit. `teamId` reste facultatif — Vercel l'accepte absent.
 */
export type ConfigurationPrete = ConfigurationGithubPrete & {
  vercelTeamId: Configuration["vercelTeamId"];
  vercelToken: string;
  supabaseUrl: string;
  supabaseAnonKey: string;
  serviceRoleKey: string;
};

/** `null` des qu'un secret manque : l'ecran doit alors dire quoi ajouter. */
export function configurationPrete(config: Configuration): ConfigurationPrete | null {
  return config.ready && config.githubToken && config.githubOwner && config.templateOwner &&
    config.templateName && config.vercelToken && config.supabaseUrl && config.supabaseAnonKey &&
    config.serviceRoleKey
    ? (config as ConfigurationPrete)
    : null;
}

export function configurationGithubPrete(config: Configuration): ConfigurationGithubPrete | null {
  return config.githubToken && config.githubOwner && config.templateOwner && config.templateName
    ? {
        githubToken: config.githubToken,
        githubOwner: config.githubOwner,
        templateOwner: config.templateOwner,
        templateName: config.templateName,
        compteGithubId: config.compteGithubId,
        compteVercelId: config.compteVercelId,
      }
    : null;
}

export async function verifierAccesVercel(config: ConfigurationPrete): Promise<void> {
  const response = await fetch(`${API_VERCEL}/v2/user`, {
    headers: { Authorization: `Bearer ${config.vercelToken}` },
    cache: "no-store",
    signal: AbortSignal.timeout(8_000),
  });
  if (!response.ok) {
    await response.body?.cancel();
    console.error("[mgs-project-deploy] Vercel credential preflight failed.", response.status);
    throw new Error("Le jeton Vercel ne donne pas accès au compte. Aucun client n’a été créé.");
  }
  await response.body?.cancel();
}

/**
 * Colonnes qui disent sur quel compte personnel vit le site. Rien pour la
 * plateforme : les routes du Centre retombent alors sur ses jetons, et la
 * creation fonctionne meme avant la migration 202611070001.
 */
function comptesHebergeurs(
  config: ConfigurationGithubPrete,
  avecVercel: boolean,
): { compte_github_id?: string; compte_vercel_id?: string } {
  return {
    ...(config.compteGithubId ? { compte_github_id: config.compteGithubId } : {}),
    ...(avecVercel && config.compteVercelId ? { compte_vercel_id: config.compteVercelId } : {}),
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

/**
 * Lecture d'un depot GitHub sans transformer un 404 en echec.
 *
 * La creation doit pouvoir distinguer « le depot n'existe pas encore » de
 * « GitHub refuse le jeton ». Le premier cas est une reprise : le depot a ete
 * genere lors d'un essai precedent, et le recréer echouerait en 422.
 */
async function githubRequestOptionnel<T>(path: string, token: string): Promise<T | null> {
  const response = await fetch(`${API_GITHUB}${path}`, {
    headers: {
      Accept: "application/vnd.github+json",
      Authorization: `Bearer ${token}`,
      "X-GitHub-Api-Version": "2022-11-28",
    },
    cache: "no-store",
    // GitHub repond 301 sur l'ancien nom d'un depot renomme et redirige vers
    // le nouveau. Suivre la redirection ferait passer un nom redevenu libre
    // pour un conflit : on lit donc la reponse brute.
    redirect: "manual",
    signal: AbortSignal.timeout(8_000),
  });
  // 404 : nom libre. 3xx : le nom a ete libere par un renommage, GitHub le
  // redirige encore mais le recreer reste possible.
  if (response.status === 404 || (response.status >= 300 && response.status < 400)) {
    await response.body?.cancel();
    return null;
  }
  const data = await response.json().catch(() => null) as { message?: string } | null;
  if (!response.ok) {
    console.error("[mgs-project-deploy] GitHub lookup failed.", response.status, data?.message);
    throw new Error("Le dépôt GitHub du site n’a pas pu être vérifié.");
  }
  return data as T;
}

/**
 * Les acces Vercel suffisent a relire un projet ou y poser des variables : ni
 * GitHub ni Supabase ne sont necessaires pour ces deux operations. Les deux
 * fonctions sont partagees avec le provisionnement d'un projet existant.
 */
type AccesVercel = { vercelToken: string; vercelTeamId?: string | undefined };

/** Meme distinction cote Vercel : un projet absent n'est pas une panne. */
export async function projetVercelOptionnel(
  config: AccesVercel,
  nom: string,
): Promise<{
  id?: string;
  name?: string;
  link?: { repo?: string; org?: string; type?: string };
  targets?: unknown;
} | null> {
  const url = new URL(`/v9/projects/${encodeURIComponent(nom)}`, API_VERCEL);
  if (config.vercelTeamId) url.searchParams.set("teamId", config.vercelTeamId);
  const response = await fetch(url, {
    headers: { Authorization: `Bearer ${config.vercelToken}` },
    cache: "no-store",
    signal: AbortSignal.timeout(8_000),
  });
  if (response.status === 404) {
    await response.body?.cancel();
    return null;
  }
  const data = await response.json().catch(() => null) as
    | { id?: string; name?: string; link?: { repo?: string; org?: string; type?: string }; error?: { message?: string } }
    | null;
  if (!response.ok) {
    console.error("[mgs-project-deploy] Vercel project lookup failed.", response.status, data?.error?.message);
    throw new Error("Le projet Vercel du site n’a pas pu être vérifié.");
  }
  return data;
}

/**
 * Pose ou remplace les variables du site sur un projet Vercel existant.
 *
 * `upsert=true` est ce qui permet de relier un projet deja cree sans le
 * supprimer : les variables d'un essai precedent sont remplacees par les
 * identifiants courants, et celles qui manquent sont ajoutees.
 */
export async function ecrireVariablesVercel(
  config: AccesVercel,
  projetId: string,
  variables: { key: string; value: string; type: string; target: string[] }[],
): Promise<void> {
  for (const variable of variables) {
    await vercelRequest(
      `/v10/projects/${projetId}/env?upsert=true`,
      config.vercelToken,
      config.vercelTeamId,
      { method: "POST", body: JSON.stringify(variable) },
    );
  }
}

/**
 * L'alias de production du projet, tel que Vercel le publie sous
 * `targets.production.alias` (meme regle que l'analyse « au peigne fin » du
 * depot). Rien n'est invente : sans cible lisible, on rend null et l'appelant
 * documente l'absence plutot que de fabriquer une adresse.
 */
export function aliasProjetVercel(
  projet: { targets?: unknown } | null | undefined,
): string | null {
  const cibles = projet?.targets;
  if (!cibles || typeof cibles !== "object") return null;
  const production = (cibles as { production?: unknown }).production;
  if (!production || typeof production !== "object") return null;
  const alias = (production as { alias?: unknown }).alias;
  const hote = Array.isArray(alias)
    ? alias.find((entree): entree is string => typeof entree === "string" && entree.trim().length > 0)
    : undefined;
  if (!hote) return null;
  const nettoye = hote.trim();
  return /^https?:\/\//i.test(nettoye) ? nettoye : `https://${nettoye}`;
}

function contenuMiddlewareSuspension(fonction: "middleware" | "proxy"): string {
  return `import { NextResponse, type NextRequest } from "next/server";

const PAGE_SUSPENDUE = \`<!doctype html>
<html lang="fr">
  <head>
    <meta charset="utf-8">
    <meta name="viewport" content="width=device-width, initial-scale=1">
    <meta name="robots" content="noindex, nofollow">
    <title>Site temporairement suspendu</title>
    <style>
      :root { color-scheme: light; font-family: Inter, ui-sans-serif, system-ui, sans-serif; background: #f7f8fa; color: #17191c; }
      * { box-sizing: border-box; }
      body { min-height: 100vh; margin: 0; display: grid; place-items: center; padding: 24px; }
      main { width: min(100%, 520px); padding: 36px; border: 1px solid #e4e6e9; border-radius: 8px; background: #fff; }
      h1 { margin: 0 0 12px; font-size: 22px; line-height: 1.3; font-weight: 600; }
      p { margin: 0; color: #5f6670; font-size: 14px; line-height: 1.6; }
      @media (prefers-color-scheme: dark) {
        :root { color-scheme: dark; background: #111315; color: #f3f4f6; }
        main { border-color: #2a2d31; background: #181a1d; }
        p { color: #a6abb3; }
      }
    </style>
  </head>
  <body>
    <main>
      <h1>Site temporairement suspendu</h1>
      <p>Ce site est temporairement suspendu. Veuillez contacter MindGraphix Solution.</p>
    </main>
  </body>
</html>\`;

export function ${fonction}(_request: NextRequest) {
  if (process.env.SITE_SUSPENDED !== "true") return NextResponse.next();
  return new Response(PAGE_SUSPENDUE, {
    status: 503,
    headers: {
      "Content-Type": "text/html; charset=utf-8",
      "Cache-Control": "no-store, no-cache, must-revalidate",
      "Retry-After": "3600",
      "X-Robots-Tag": "noindex, nofollow",
    },
  });
}

export const config = { matcher: ["/:path*"] };
`;
}

async function assurerMiddlewareSuspension(
  owner: string,
  repo: string,
  branche: string,
  token: string,
): Promise<void> {
  type ContenuGitHub = { content?: string; encoding?: string };
  const packagePath = `/repos/${owner}/${repo}/contents/templates/next-generic/package.json?ref=${encodeURIComponent(branche)}`;
  const manifeste = await githubRequest<ContenuGitHub>(packagePath, token);
  if (manifeste.encoding !== "base64" || typeof manifeste.content !== "string") {
    throw new Error("Le modèle Next.js n’a pas confirmé son manifeste.");
  }
  let versionNext: string | undefined;
  try {
    const packageJson = JSON.parse(Buffer.from(manifeste.content, "base64").toString("utf8")) as {
      dependencies?: { next?: unknown };
      devDependencies?: { next?: unknown };
    };
    const version = packageJson.dependencies?.next ?? packageJson.devDependencies?.next;
    versionNext = typeof version === "string" ? version : undefined;
  } catch {
    throw new Error("La version Next.js du modèle ne peut pas être vérifiée.");
  }
  const major = versionNext?.match(/\d+/)?.[0];
  if (!major) throw new Error("La version Next.js du modèle ne peut pas être vérifiée.");
  const fonction = Number(major) >= 16 ? "proxy" : "middleware";
  const chemin = `templates/next-generic/${fonction === "proxy" ? "proxy.ts" : "middleware.ts"}`;
  const cheminEncode = chemin.split("/").map(encodeURIComponent).join("/");
  const cheminApi = `/repos/${owner}/${repo}/contents/${cheminEncode}?ref=${encodeURIComponent(branche)}`;
  const existant = await githubRequestOptionnel<ContenuGitHub>(cheminApi, token);
  if (existant) {
    if (existant.encoding !== "base64" || typeof existant.content !== "string") {
      throw new Error("Le middleware existant du modèle ne peut pas être vérifié.");
    }
    const contenu = Buffer.from(existant.content, "base64").toString("utf8");
    if (contenu.includes("SITE_SUSPENDED") && contenu.includes("503")) return;
    throw new Error("Le modèle contient déjà un middleware incompatible avec la suspension automatique.");
  }

  await githubRequest(
    `/repos/${owner}/${repo}/contents/${cheminEncode}`,
    token,
    {
      method: "PUT",
      body: JSON.stringify({
        message: "Add reversible site suspension response",
        content: Buffer.from(contenuMiddlewareSuspension(fonction), "utf8").toString("base64"),
        branch: branche,
      }),
    },
  );
}

async function verifierModeleConnecteur(owner: string, repo: string, token: string) {
  type EntreeGitHub = { name: string; type: "dir" | "file" };
  const [
    racine,
    routes,
    composants,
    bibliotheques,
    pageAdmin,
    relaisActivite,
    helperActivite,
    formulaireConnexion,
    routeDeconnexion,
    racineMobile,
    ecranMobile,
    configurationMobile,
    routeMobileConnecteur,
    manifesteMobile,
    configExpo,
    workflowMobile,
  ] = await Promise.all([
    githubRequest<EntreeGitHub[]>(`/repos/${owner}/${repo}/contents/templates/next-generic`, token),
    githubRequest<EntreeGitHub[]>(`/repos/${owner}/${repo}/contents/templates/next-generic/app/api/agency`, token),
    githubRequest<EntreeGitHub[]>(`/repos/${owner}/${repo}/contents/templates/next-generic/components/agency`, token),
    githubRequest<EntreeGitHub[]>(`/repos/${owner}/${repo}/contents/templates/next-generic/lib/agency`, token),
    githubRequest<EntreeGitHub>(`/repos/${owner}/${repo}/contents/templates/next-generic/app/admin/page.tsx`, token),
    githubRequest<EntreeGitHub>(`/repos/${owner}/${repo}/contents/templates/next-generic/app/api/client-activity/route.ts`, token),
    githubRequest<EntreeGitHub>(`/repos/${owner}/${repo}/contents/templates/next-generic/lib/customer-activity.ts`, token),
    githubRequest<EntreeGitHub>(`/repos/${owner}/${repo}/contents/templates/next-generic/app/connexion/form.tsx`, token),
    githubRequest<EntreeGitHub>(`/repos/${owner}/${repo}/contents/templates/next-generic/app/api/deconnexion/route.ts`, token),
    githubRequest<EntreeGitHub[]>(`/repos/${owner}/${repo}/contents/templates/expo-generic/mobile/src/app`, token),
    githubRequest<EntreeGitHub>(`/repos/${owner}/${repo}/contents/templates/expo-generic/mobile/src/app/index.tsx`, token),
    githubRequest<EntreeGitHub>(`/repos/${owner}/${repo}/contents/templates/next-generic/app/api/mobile/config/route.ts`, token),
    githubRequest<EntreeGitHub>(`/repos/${owner}/${repo}/contents/templates/next-generic/app/api/mobile/agency/route.ts`, token),
    githubRequest<EntreeGitHub>(`/repos/${owner}/${repo}/contents/templates/expo-generic/mobile/package.json`, token),
    githubRequest<EntreeGitHub>(`/repos/${owner}/${repo}/contents/templates/expo-generic/mobile/app.config.ts`, token),
    githubRequest<EntreeGitHub>(`/repos/${owner}/${repo}/contents/.github/workflows/build-client-android.yml`, token),
  ]);

  const racineValide = Array.isArray(racine) &&
    ["app", "components", "lib", "package.json"].every((nom) => racine.some((entree) => entree.name === nom));
  if (
    !racineValide ||
    !Array.isArray(routes) || routes.length === 0 ||
    !Array.isArray(composants) || composants.length === 0 ||
    !Array.isArray(bibliotheques) || bibliotheques.length === 0 ||
    pageAdmin?.type !== "file" ||
    relaisActivite?.type !== "file" ||
    helperActivite?.type !== "file" ||
    formulaireConnexion?.type !== "file" ||
    routeDeconnexion?.type !== "file" ||
    !Array.isArray(racineMobile) ||
    !racineMobile.some((entree) => entree.name === "login.tsx") ||
    ecranMobile?.type !== "file" ||
    configurationMobile?.type !== "file" ||
    routeMobileConnecteur?.type !== "file" ||
    manifesteMobile?.type !== "file" ||
    configExpo?.type !== "file" ||
    workflowMobile?.type !== "file"
  ) {
    throw new Error(
      "Le dépôt modèle ne contient pas les gabarits web, Expo mobile et leurs passerelles. Synchronisez les modèles puis réessayez.",
    );
  }
}

/**
 * Le modele doit etre un depot modele pour etre genere. Seul son proprietaire
 * peut le marquer : un administrateur qui publie sur son compte personnel lit
 * le modele sans pouvoir le modifier, d'ou la lecture avant toute ecriture.
 */
async function marquerModele(config: ConfigurationGithubPrete): Promise<void> {
  const modele = await githubRequest<{ is_template?: boolean }>(
    `/repos/${config.templateOwner}/${config.templateName}`,
    config.githubToken,
  );
  if (modele?.is_template === true) return;
  await githubRequest(
    `/repos/${config.templateOwner}/${config.templateName}`,
    config.githubToken,
    { method: "PATCH", body: JSON.stringify({ is_template: true }) },
  );
}

export async function verifierConfigurationProvisionnement(config: ConfigurationPrete): Promise<void> {
  await Promise.all([
    verifierModeleConnecteur(config.templateOwner, config.templateName, config.githubToken),
    verifierAccesVercel(config),
  ]);
}

export async function verifierConfigurationGithubProvisionnement(config: ConfigurationGithubPrete): Promise<void> {
  await verifierModeleConnecteur(config.templateOwner, config.templateName, config.githubToken);
}

type ConfigurationAuthPrete = Pick<Configuration, "supabaseUrl" | "supabaseAnonKey"> & {
  supabaseUrl: string;
  supabaseAnonKey: string;
};

export async function envoyerLienConnexionClient(
  config: ConfigurationAuthPrete,
  email: string,
  siteId: string,
): Promise<boolean> {
  const controleur = new AbortController();
  const delai = setTimeout(() => controleur.abort(), 10_000);
  try {
    const url = new URL("/functions/v1/auth-email-start", config.supabaseUrl);
    const reponse = await fetch(url, {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        apikey: config.supabaseAnonKey,
        Authorization: `Bearer ${config.supabaseAnonKey}`,
      },
      body: JSON.stringify({
        brand: "mgs",
        siteId,
        email,
        emailRedirectTo: `${PLATEFORME_URL}/auth/site-callback?site_id=${encodeURIComponent(siteId)}`,
      }),
      signal: controleur.signal,
      cache: "no-store",
    });
    const resultat = await reponse.json().catch(() => null);
    if (!reponse.ok || resultat?.ok !== true) {
      console.error("[mgs-project-deploy] Envoi du lien de connexion client refusé.", {
        status: reponse.status,
      });
      return false;
    }
    return true;
  } catch (error) {
    console.error("[mgs-project-deploy] Envoi du lien de connexion client impossible.", error);
    return false;
  } finally {
    clearTimeout(delai);
  }
}

export type DisponibiliteNomProjet =
  | { disponible: true; nom: string; repo: string }
  | { disponible: false; nom: string; repo: string; suggestions: string[]; message: string };

/**
 * Verifie qu'un nom de site produit encore un depot et un projet libres.
 *
 * Appelee avant la creation en base : sans ce controle, un nom deja pris sur
 * GitHub laissait un site provisionne sans depot, decouvert seulement apres
 * l'echec de la generation. Le nom libre n'est jamais garanti (la creation
 * reste une course), mais l'utilisateur est prevenu avant toute ecriture et
 * recoit des variantes deja verifiees.
 */
export async function verifierDisponibiliteNom(
  config: ConfigurationPrete,
  siteName: string,
): Promise<DisponibiliteNomProjet> {
  const nom = nomProjetSite(siteName);
  if (!nom) {
    throw new Error("Le nom public du site doit contenir au moins une lettre ou un chiffre.");
  }
  const repo = `${config.githubOwner}/${nom}`;
  const [depot, projet] = await Promise.all([
    githubRequestOptionnel<{ full_name?: string }>(`/repos/${repo}`, config.githubToken),
    projetVercelOptionnel(config, nom),
  ]);
  if (!depot && !projet) return { disponible: true, nom, repo };

  const conflits = [
    depot ? `le dépôt GitHub « ${repo} »` : null,
    projet ? `le projet Vercel « ${nom} »` : null,
  ].filter((valeur): valeur is string => Boolean(valeur));
  const suggestions = await proposerNomsLibres(config, nom);
  const message = [
    `${conflits.join(" et ")} ${conflits.length > 1 ? "existent" : "existe"} déjà.`,
    "Rien n’a été créé : choisissez un autre nom de site, ou supprimez/renommez la ressource existante.",
  ].join(" ");
  return { disponible: false, nom, repo, suggestions, message };
}

export async function verifierDisponibiliteNomGithub(
  config: ConfigurationGithubPrete,
  siteName: string,
): Promise<DisponibiliteNomProjet> {
  const nom = nomProjetSite(siteName);
  if (!nom) {
    throw new Error("Le nom du site doit contenir au moins une lettre ou un chiffre.");
  }
  const repo = `${config.githubOwner}/${nom}`;
  const depot = await githubRequestOptionnel<{ full_name?: string }>(`/repos/${repo}`, config.githubToken);
  if (!depot) return { disponible: true, nom, repo };
  const suggestions: string[] = [];
  for (let suffixe = 2; suffixe <= 6 && suggestions.length < 3; suffixe += 1) {
    const candidat = `${nom.slice(0, 49 - String(suffixe).length)}-${suffixe}`;
    const existant = await githubRequestOptionnel(`/repos/${config.githubOwner}/${candidat}`, config.githubToken);
    if (!existant) suggestions.push(candidat);
  }
  return {
    disponible: false,
    nom,
    repo,
    suggestions,
    message: `Le dépôt GitHub « ${repo} » existe déjà. Rien n’a été créé : choisissez un autre nom de site ou renommez le dépôt existant.`,
  };
}

/** Trois variantes au plus, verifiees des deux cotes avant d'etre proposees. */
async function proposerNomsLibres(config: ConfigurationPrete, base: string): Promise<string[]> {
  const libres: string[] = [];
  for (let suffixe = 2; suffixe <= 6 && libres.length < 3; suffixe += 1) {
    const candidat = `${base.slice(0, 49 - String(suffixe).length)}-${suffixe}`;
    const [depot, projet] = await Promise.all([
      githubRequestOptionnel(`/repos/${config.githubOwner}/${candidat}`, config.githubToken),
      projetVercelOptionnel(config, candidat),
    ]);
    if (!depot && !projet) libres.push(candidat);
  }
  return libres;
}

/**
 * Le site et son espace, lus sans passer par la table des identifiants.
 *
 * La jointure est ramenee a une ligne comme partout ailleurs dans la console :
 * PostgREST renvoie un objet pour une relation many-to-one et un tableau des
 * qu'il doute de la cardinalite.
 */
async function lireSiteLie(
  admin: ReturnType<typeof getAdminClient>,
  siteId: string,
): Promise<SiteTenu | null> {
  const { data, error } = await admin
    .from("sites")
    .select("id,name,site_type,url,github_repository,vercel_project_id,deployment_status,archived_at,tenant:tenants(id,status)")
    .eq("id", siteId)
    .maybeSingle();
  if (error) {
    console.error("[mgs-project-deploy] Site illisible.", error.message);
    return null;
  }
  const site = data as SiteLie | null;
  if (!site) return null;
  const tenant: { id: string; status: string } | null = Array.isArray(site.tenant)
    ? site.tenant[0] ?? null
    : site.tenant ?? null;
  return { ...site, tenant };
}

/**
 * L'adresse du responsable de l'espace, pour `MGS_SITE_ADMIN_EMAILS`.
 *
 * Elle se deduit de l'appartenance admin de l'espace, pas d'une saisie : la
 * reprise n'a pas de formulaire, donc elle n'a pas d'e-mail a demander. Le role
 * `admin` est cherche en premier — c'est lui qui a ete relie au provisionnement —
 * et une appartenance quelconque sert de repli plutot que de faire echouer un
 * deploiement sur un libelle de role.
 */
async function emailResponsable(
  admin: ReturnType<typeof getAdminClient>,
  tenantId: string,
): Promise<string | null> {
  const { data: admins, error: erreurAdmins } = await admin
    .from("tenant_memberships")
    .select("user_id")
    .eq("tenant_id", tenantId)
    .eq("role", "admin")
    .limit(1);
  if (erreurAdmins) {
    console.error("[mgs-project-deploy] Appartenance admin illisible.", erreurAdmins.message);
    return null;
  }
  const userId = (admins?.[0] as { user_id?: string } | undefined)?.user_id;
  if (!userId) return null;
  const identites = await resoudreIdentites(admin, [userId]);
  return identites.get(userId)?.email ?? null;
}

type EntreesCreation = {
  site_id: string;
  site_name: string;
  site_type: TypeSite;
  site_key: string;
  site_secret: string;
  admin_email: string;
  inviterResponsable?: boolean;
  deployerVercel?: boolean;
  programmationLangage?: string;
  /** Renseignee par la reprise : les identifiants viennent d'etre renouveles. */
  identifiantsRenouveles?: boolean;
};

function descriptionDepot(entrees: EntreesCreation): string {
  const technologie = entrees.programmationLangage
    ? ` Technologie choisie : ${entrees.programmationLangage}.`
    : "";
  return `Site client ${entrees.site_name} — connecteur MindGraphixSolution.${technologie}`;
}

async function creerDepotGithubSeulement(
  admin: ReturnType<typeof getAdminClient>,
  config: ConfigurationGithubPrete,
  authorization: { email: string },
  entrees: EntreesCreation,
): Promise<ProjetCree> {
  const normalized = nomProjetSite(entrees.site_name);
  if (!normalized) throw new Error("Le nom du site doit contenir au moins une lettre ou un chiffre.");
  const githubRepository = `${config.githubOwner}/${normalized}`;
  const { data: associations, error: associationError } = await admin
    .from("sites")
    .select("github_repository,vercel_project_id")
    .eq("id", entrees.site_id)
    .maybeSingle();
  if (associationError || !associations) {
    throw new Error("Les associations GitHub du site n’ont pas pu être vérifiées.");
  }
  if (associations.github_repository && associations.github_repository.toLowerCase() !== githubRepository.toLowerCase()) {
    throw new Error("Ce site est déjà associé à un autre dépôt GitHub. Aucun projet existant ne sera modifié.");
  }
  const depotExistant = await githubRequestOptionnel<{
    id?: number;
    full_name?: string;
    default_branch?: string;
  }>(`/repos/${githubRepository}`, config.githubToken);
  let depot = depotExistant;
  if (!depot) {
    await verifierModeleConnecteur(config.templateOwner, config.templateName, config.githubToken);
    await marquerModele(config);
    depot = await githubRequest<{ id?: number; full_name?: string; default_branch?: string }>(
      `/repos/${config.templateOwner}/${config.templateName}/generate`,
      config.githubToken,
      {
        method: "POST",
        body: JSON.stringify({
          owner: config.githubOwner,
          name: normalized,
          description: descriptionDepot(entrees),
          private: true,
          include_all_branches: false,
        }),
      },
    );
  } else if (associations.github_repository !== githubRepository) {
    throw new Error("Un dépôt GitHub portant ce nom existe déjà mais n’est pas associé à ce site.");
  }
  if (typeof depot?.id !== "number" || !Number.isSafeInteger(depot.id)) {
    throw new Error("GitHub n’a pas confirmé le dépôt généré.");
  }
  if (!associations.github_repository) {
    const { data: saved, error } = await admin
      .from("sites")
      .update({ github_repository: githubRepository, ...comptesHebergeurs(config, false) })
      .eq("id", entrees.site_id)
      .is("github_repository", null)
      .select("id")
      .maybeSingle();
    if (error || !saved) throw new Error("Le dépôt existe, mais son association à ce site n’a pas pu être enregistrée.");
  }
  await journaliserAction(admin, authorization.email, {
    action: "depot_client_cree",
    cible: "sites",
    cible_id: entrees.site_id,
    avant: null,
    apres: { github_repository: githubRepository },
    detail: { programmation_langage: entrees.programmationLangage ?? null },
  });
  return {
    github_repository: `https://github.com/${githubRepository}`,
    vercel_project: null,
    website_url: null,
    invitation_sent: false,
    client_user_id: null,
    deployment_status: null,
    deployment_id: null,
    avertissement: null,
  };
}

/**
 * Demarre le premier build de production dans Vercel.
 *
 * La creation d'un projet relie le depot Git mais ne lance pas forcement un
 * deploiement. Sans cet appel, le site resterait indefiniment « queued » alors
 * que le depot et le projet existent. Un second essai couvre le delai pendant
 * lequel GitHub n'a pas encore rendu le nouveau depot visible a Vercel.
 */
async function declencherPremierDeploiement(
  config: ConfigurationPrete,
  projetId: string,
  repoName: string,
  depot: { id: number; default_branch: string },
): Promise<{ id: string | null; avertissement: string | null }> {
  const corps = JSON.stringify({
    name: repoName,
    project: projetId,
    target: "production",
    gitSource: {
      type: "github",
      repoId: String(depot.id),
      ref: depot.default_branch,
    },
  });

  for (let tentative = 0; tentative < 2; tentative += 1) {
    try {
      const deploiement = await vercelRequest<{ id?: string; uid?: string }>(
        "/v13/deployments",
        config.vercelToken,
        config.vercelTeamId,
        { method: "POST", body: corps },
      );
      const id = typeof deploiement.id === "string"
        ? deploiement.id
        : typeof deploiement.uid === "string" ? deploiement.uid : null;
      return id
        ? { id, avertissement: null }
        : { id: null, avertissement: "Vercel n’a pas confirmé l’identifiant du premier déploiement." };
    } catch (error) {
      if (tentative === 0) {
        await new Promise((resolve) => setTimeout(resolve, 1_500));
        continue;
      }
      console.error("[mgs-project-deploy] Premier deploiement non demarre.", error);
      return {
        id: null,
        avertissement: "Le dépôt et le projet existent, mais Vercel n’a pas confirmé le démarrage du premier déploiement. Vérifiez l’intégration GitHub du compte Vercel.",
      };
    }
  }

  return { id: null, avertissement: null };
}

/**
 * Le projet GitHub/Vercel, du depot au premier deploiement.
 *
 * Les deux chemins — creation immediate et reprise — passent par ici, donc le
 * depot, les variables, la conservation en cas d'echec et l'ecriture des references
 * n'existent qu'une fois. Une divergence entre les deux se verrait sur le client
 * d'un site deploye par l'un et jamais par l'autre.
 *
 * Elle leve, elle ne repond pas : les erreurs viennent de GitHub ou de Vercel et
 * ont chacune leur message. Les ressources externes ne sont jamais supprimees
 * automatiquement, meme si une etape ulterieure echoue.
 */
export async function creerProjet(
  admin: ReturnType<typeof getAdminClient>,
  config: ConfigurationGithubPrete | ConfigurationPrete,
  authorization: { email: string },
  entrees: EntreesCreation,
): Promise<ProjetCree> {
  if (entrees.deployerVercel === false) {
    return creerDepotGithubSeulement(admin, config, authorization, entrees);
  }
  if (!("vercelToken" in config) || !config.vercelToken) {
    throw new Error("La configuration Vercel est requise pour déployer ce site.");
  }
  const normalized = nomProjetSite(entrees.site_name);
  if (!normalized) {
    throw new Error("Le nom du site doit contenir au moins une lettre ou un chiffre.");
  }
  const repoName = normalized;
  const websiteUrl = `https://${repoName}.vercel.app`;
  const githubRepository = `${config.githubOwner}/${repoName}`;

  try {
    const { data: associations, error: associationError } = await admin
      .from("sites")
      .select("github_repository,vercel_project_id")
      .eq("id", entrees.site_id)
      .maybeSingle();
    if (associationError || !associations) {
      throw new Error("Les associations GitHub et Vercel de ce site n’ont pas pu être vérifiées.");
    }

    const depotEnregistre = typeof associations.github_repository === "string"
      ? associations.github_repository
      : null;
    const projetEnregistre = typeof associations.vercel_project_id === "string"
      ? associations.vercel_project_id
      : null;
    if (depotEnregistre && depotEnregistre.toLowerCase() !== githubRepository.toLowerCase()) {
      throw new Error("Ce site est déjà associé à un autre dépôt GitHub. Aucun projet existant ne sera modifié.");
    }

    const [depotExistant, projetExistant] = await Promise.all([
      githubRequestOptionnel<{
        id?: number;
        full_name?: string;
        default_branch?: string;
      }>(`/repos/${githubRepository}`, config.githubToken),
      projetVercelOptionnel(config, projetEnregistre ?? repoName),
    ]);

    if (projetEnregistre && (!projetExistant || projetExistant.id !== projetEnregistre)) {
      throw new Error("Le projet Vercel associé à ce site est introuvable. Vérifiez la liaison avant de réessayer.");
    }
    if (projetExistant && (!projetEnregistre || projetExistant.id !== projetEnregistre)) {
      throw new Error("Un projet Vercel portant ce nom existe déjà mais n’est pas associé à ce site. Aucune variable ne sera modifiée.");
    }
    if (projetExistant && projetExistant.name !== repoName) {
      throw new Error("Le nom du projet Vercel ne correspond pas à celui attendu pour ce site.");
    }

    if (projetExistant?.link && projetExistant.link.type !== "github") {
      throw new Error("Le projet Vercel associé utilise une autre intégration Git. Vérifiez-la avant de réessayer.");
    }
    const depotVercel = projetExistant?.link?.type === "github" &&
      projetExistant.link.org &&
      projetExistant.link.repo
      ? `${projetExistant.link.org}/${projetExistant.link.repo}`.toLowerCase()
      : null;
    const projetLieAuDepotAttendu = Boolean(
      projetExistant &&
      projetExistant.id === projetEnregistre &&
      depotVercel === githubRepository.toLowerCase(),
    );
    if (projetExistant?.link && !projetLieAuDepotAttendu) {
      throw new Error("Le projet Vercel associé à ce site est relié à un autre dépôt GitHub.");
    }
    const depotAssocieAuSite = depotEnregistre?.toLowerCase() === githubRepository.toLowerCase() ||
      projetLieAuDepotAttendu;
    if (depotExistant && !depotAssocieAuSite) {
      throw new Error("Un dépôt GitHub portant ce nom existe déjà mais n’est pas associé à ce site. Aucun projet ne sera réutilisé.");
    }
    if (projetExistant && !depotExistant) {
      throw new Error("Le dépôt GitHub associé au projet Vercel est introuvable. Vérifiez la liaison avant de réessayer.");
    }

    let depot: { id: number; default_branch: string };
    if (depotExistant) {
      if (typeof depotExistant.id !== "number" || !Number.isSafeInteger(depotExistant.id)) {
        throw new Error("Le dépôt GitHub existant n’a pas confirmé son identifiant.");
      }
      depot = {
        id: depotExistant.id,
        default_branch: typeof depotExistant.default_branch === "string" && depotExistant.default_branch
          ? depotExistant.default_branch
          : "main",
      };
    } else {
      await verifierModeleConnecteur(config.templateOwner, config.templateName, config.githubToken);
      await marquerModele(config);
      const depotGenere = await githubRequest<{ id?: number; full_name?: string; default_branch?: string }>(
        `/repos/${config.templateOwner}/${config.templateName}/generate`,
        config.githubToken,
        {
          method: "POST",
          body: JSON.stringify({
            owner: config.githubOwner,
            name: repoName,
            description: descriptionDepot(entrees),
            private: true,
            include_all_branches: false,
          }),
        },
      );
      if (
        typeof depotGenere?.id !== "number" ||
        !Number.isSafeInteger(depotGenere.id) ||
        typeof depotGenere.full_name !== "string"
      ) {
        throw new Error("GitHub n’a pas confirmé le dépôt généré.");
      }
      depot = {
        id: depotGenere.id,
        default_branch: typeof depotGenere.default_branch === "string" && depotGenere.default_branch
          ? depotGenere.default_branch
          : "main",
      };
    }
    if (!projetExistant) {
      await assurerMiddlewareSuspension(config.githubOwner, repoName, depot.default_branch, config.githubToken);
    }
    if (!depotEnregistre) {
      const { data: depotEnregistre, error: erreurDepot } = await admin
        .from("sites")
        .update({ github_repository: githubRepository, ...comptesHebergeurs(config, false) })
        .eq("id", entrees.site_id)
        .is("github_repository", null)
        .select("id")
        .maybeSingle();
      if (erreurDepot || !depotEnregistre) {
        throw new Error("Le dépôt GitHub existe, mais son association à ce site n’a pas pu être enregistrée.");
      }
    }
    const targets = ["production", "preview", "development"];
    const environmentVariables = [
      { key: "MGS_PLATFORM_URL", value: PLATEFORME_URL, type: "plain", target: targets },
      { key: "MGS_SITE_ID", value: entrees.site_id, type: "plain", target: targets },
      { key: "MGS_SITE_NAME", value: entrees.site_name, type: "plain", target: targets },
      { key: "MGS_SITE_TYPE", value: entrees.site_type, type: "plain", target: targets },
      { key: "MGS_WEBSITE_URL", value: websiteUrl, type: "plain", target: targets },
      { key: "MGS_TEMPLATE_VERSION", value: "1.3.0", type: "plain", target: targets },
      { key: "NEXT_PUBLIC_SUPABASE_URL", value: config.supabaseUrl, type: "plain", target: targets },
      { key: "NEXT_PUBLIC_SUPABASE_ANON_KEY", value: config.supabaseAnonKey, type: "encrypted", target: targets },
      // Preview builds run code from non-production branches. Never give them
      // the production site credential or administrator identity.
      { key: "MGS_SITE_KEY", value: entrees.site_key, type: "encrypted", target: ["production"] },
      { key: "MGS_SITE_SECRET", value: entrees.site_secret, type: "encrypted", target: ["production"] },
      { key: "MGS_SITE_ADMIN_EMAILS", value: entrees.admin_email, type: "encrypted", target: ["production"] },
    ];
    const variablesNouveauProjet = [
      ...environmentVariables,
      { key: "SITE_SUSPENDED", value: "false", type: "plain", target: targets },
    ];
    let project: { id?: string; name?: string };
    let lienExistant = false;
    if (projetExistant) {
      if (typeof projetExistant.id !== "string") {
        throw new Error("Le projet Vercel associé à ce site n’a pas confirmé son identifiant.");
      }
      project = projetExistant;
      lienExistant = true;
      if (!projetLieAuDepotAttendu) {
        await vercelRequest(
          `/v9/projects/${projetExistant.id}`,
          config.vercelToken,
          config.vercelTeamId,
          {
            method: "PATCH",
            body: JSON.stringify({ gitRepository: { type: "github", repo: githubRepository } }),
          },
        );
      }
      // Le projet relie doit lui aussi disposer du garde-fou SITE_SUSPENDED :
      // on le pose uniquement s'il est absent, jamais en ecrasant un vrai true.
      let siteSuspendedExistant: string | null = null;
      try {
        siteSuspendedExistant = await lireSiteSuspended(projetExistant.id, {
          token: config.vercelToken,
          teamId: config.vercelTeamId,
        });
      } catch {
        siteSuspendedExistant = null;
      }
      if (siteSuspendedExistant === null) {
        await ecrireVariablesVercel(config, projetExistant.id, [
          { key: "SITE_SUSPENDED", value: "false", type: "plain", target: targets },
        ]);
      }
      await ecrireVariablesVercel(config, projetExistant.id, environmentVariables);
    } else {
      const projectQuery = new URLSearchParams();
      if (config.vercelTeamId) projectQuery.set("teamId", config.vercelTeamId);
      const projectPath = `/v11/projects${projectQuery.size ? `?${projectQuery}` : ""}`;
      project = await vercelRequest<{ id?: string; name?: string }>(
        projectPath,
        config.vercelToken,
        config.vercelTeamId,
        {
          method: "POST",
          body: JSON.stringify({
            name: repoName,
            framework: "nextjs",
            rootDirectory: "templates/next-generic",
            gitRepository: { type: "github", repo: githubRepository },
            environmentVariables: variablesNouveauProjet,
          }),
        },
      );
      if (!project.id) throw new Error("Vercel n’a pas confirmé l’identifiant du projet.");
      const { data: projetEnregistre, error: erreurProjet } = await admin
        .from("sites")
        .update({ vercel_project_id: project.id, ...comptesHebergeurs(config, true) })
        .eq("id", entrees.site_id)
        .is("vercel_project_id", null)
        .select("id")
        .maybeSingle();
      if (erreurProjet || !projetEnregistre) {
        throw new Error("Le projet Vercel existe, mais son association à ce site n’a pas pu être enregistrée.");
      }
    }
    if (!project.id) throw new Error("Vercel n’a pas confirmé l’identifiant du projet.");
    const { data: savedSite, error: updateError } = await admin
      .from("sites")
      .update({
        url: websiteUrl,
        github_repository: githubRepository,
        vercel_project_id: project.id,
        deployment_status: "queued",
      })
      .eq("id", entrees.site_id)
      .select("id")
      .maybeSingle();
    if (updateError || !savedSite) {
      console.error("[mgs-project-deploy] Cannot save project references.", updateError?.message);
      throw new Error("Le projet est créé, mais ses références ne peuvent pas être enregistrées dans le tableau de bord.");
    }

    const premierDeploiement = await declencherPremierDeploiement(
      config,
      project.id,
      repoName,
      depot,
    );
    if (premierDeploiement.id) {
      const { error: deploymentError } = await admin
        .from("sites")
        .update({
          deployment_status: "queued",
          deployment_id: premierDeploiement.id,
          deployment_updated_at: new Date().toISOString(),
        })
        .eq("id", entrees.site_id)
        .is("deployment_id", null);
      if (deploymentError) {
        console.error("[mgs-project-deploy] Cannot save the first deployment reference.", deploymentError.message);
      }
    }

    let invitationSent = false;
    let clientUserId: string | null = null;
    let invitationError: { message: string } | null = null;
    if (entrees.inviterResponsable) {
      const redirectTo = `${PLATEFORME_URL}/auth/site-callback?site_id=${encodeURIComponent(entrees.site_id)}`;
      const { data: userId, error: lookupError } = await admin.rpc("user_id_par_email", {
        p_email: entrees.admin_email,
      });
      if (lookupError) {
        invitationError = { message: "Le compte responsable n’a pas pu être vérifié." };
      } else if (typeof userId === "string") {
        clientUserId = userId;
        const { data: compte, error: compteError } = await admin.auth.admin.getUserById(userId);
        if (compteError) {
          invitationError = compteError;
        } else if (compte.user && !compte.user.email_confirmed_at) {
          const confirmation = await admin.auth.resend({
            type: "signup",
            email: entrees.admin_email,
            options: { emailRedirectTo: redirectTo },
          });
          invitationError = confirmation.error;
          invitationSent = !confirmation.error;
        } else if (compte.user?.email_confirmed_at) {
          invitationSent = await envoyerLienConnexionClient(config, entrees.admin_email, entrees.site_id);
          if (!invitationSent) {
            invitationError = { message: "Le lien de connexion n’a pas pu être envoyé." };
          }
        }
      } else {
        const invitation = await admin.auth.admin.inviteUserByEmail(entrees.admin_email, { redirectTo });
        invitationError = invitation.error;
        invitationSent = !invitation.error;
        clientUserId = invitation.data.user?.id ?? null;
      }
    }
    if (invitationError && !/already registered|already exists|already been registered/i.test(invitationError.message)) {
      console.error("[mgs-project-deploy] Admin invitation could not be sent.", invitationError.message);
    }
    const avertissement = [
      premierDeploiement.avertissement,
      invitationError ? "Le projet est créé, mais l’invitation du responsable n’a pas été envoyée." : null,
    ].filter((message): message is string => Boolean(message)).join(" ") || null;

    await journaliserAction(admin, authorization.email, {
      action: "projet_client_deploye",
      cible: "sites",
      cible_id: entrees.site_id,
      avant: null,
      apres: {
        github_repository: githubRepository,
        vercel_project_id: project.id,
        url: websiteUrl,
        deployment_status: "queued",
        deployment_id: premierDeploiement.id,
      },
      detail: {
        admin_email: entrees.admin_email,
        invitation_sent: invitationSent,
        client_user_id: clientUserId,
        identifiants_renouveles: entrees.identifiantsRenouveles === true,
        lien_existant: lienExistant,
        avertissement,
      },
    });

    return {
      github_repository: `https://github.com/${githubRepository}`,
      vercel_project: `https://vercel.com/dashboard/projects/${project.id}`,
      website_url: websiteUrl,
      invitation_sent: invitationSent,
      client_user_id: clientUserId,
      deployment_status: "queued",
      deployment_id: premierDeploiement.id,
      avertissement,
    };
  } catch (error) {
    const message = error instanceof Error ? error.message : "Le projet n’a pas pu être créé.";
    console.error("[mgs-project-deploy] Echec de la creation, ressources externes conservees.", message);
    throw new Error(`${message} Aucune ressource GitHub ou Vercel n’a été supprimée automatiquement ; vérifiez les deux plateformes avant un nouvel essai.`);
  }
}

export async function GET(request: Request) {
  const authorization = await requirePlatformPermission(request, "sites.view");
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
  const authorization = await requirePlatformPermission(request, "sites.provision");
  if ("response" in authorization) return authorization.response;
  if (!roleAutorisePermission(authorization.role, "secrets.manage")) {
    return NextResponse.json({ error: "Droits insuffisants pour gérer les secrets.", code: "ACCES_REFUSE" }, { status: 403 });
  }
  const reauthentification = await exigerReauthentification(request, authorization.email);
  if (reauthentification) return reauthentification;
  const config = configurationPrete(configuration());
  if (!config) {
    return NextResponse.json(
      { error: "La création automatique n’est pas configurée. Ajoutez les secrets GitHub et Vercel sur le déploiement de la plateforme." },
      { status: 503 },
    );
  }

  const admin = getAdminClient();
  const corps = await request.json().catch(() => null);

  // Deux schemas plutot qu'un seul facultatif : `site_secret` ne peut pas etre
  // absent du chemin de creation, ou le deploy accepterait une requete qui ne
  // prouve rien. Le `reprise: true` est ce qui distingue les deux, jamais
  // l'absence d'un champ.
  if ((corps as { reprise?: unknown } | null)?.reprise === true) {
    const parsedReprise = repriseSchema.safeParse(corps);
    if (!parsedReprise.success) {
      return NextResponse.json({ error: "Site invalide." }, { status: 400 });
    }
    // Un site commence sur le compte personnel d'un administrateur se termine
    // sur ce meme compte, quel que soit l'administrateur qui reprend.
    let configReprise: ConfigurationPrete | null = config;
    try {
      const personnelle = await configurationPersonnelleSite(parsedReprise.data.site_id);
      if (personnelle) configReprise = configurationPrete(configuration(personnelle));
    } catch (error) {
      return NextResponse.json(
        { error: error instanceof Error ? error.message : "Les comptes personnels de ce site sont indisponibles." },
        { status: 409 },
      );
    }
    if (!configReprise) {
      return NextResponse.json(
        { error: "Ce site est hébergé sur des comptes personnels incomplets : le compte Vercel de son propriétaire doit être reconnecté." },
        { status: 409 },
      );
    }
    return reprendre(admin, configReprise, authorization, parsedReprise.data.site_id);
  }

  const parsed = payloadSchema.safeParse(corps);
  if (!parsed.success) {
    return NextResponse.json({ error: "Informations de site ou d’administrateur invalides." }, { status: 400 });
  }

  const input = parsed.data;
  const { data: credential, error: credentialError } = await admin
    .from("site_credentials")
    .select("secret_hash,site:sites(site_type,url,github_repository,vercel_project_id,deployment_status,archived_at,tenant:tenants(status))")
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
  if (!linkedSite || linkedSite.archived_at || tenant?.status === "suspended") {
    return NextResponse.json({ error: "Ce site n’existe plus ou son espace client est suspendu." }, { status: 409 });
  }
  const typeSite = z.enum(TYPES_SITE).safeParse(linkedSite.site_type);
  if (!typeSite.success) {
    return NextResponse.json({ error: "Le type de site ne peut pas être vérifié." }, { status: 409 });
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

  try {
    const projet = await creerProjet(admin, config, authorization, {
      site_id: input.site_id,
      site_name: input.site_name,
      site_type: typeSite.data,
      site_key: input.site_key,
      site_secret: input.site_secret,
      admin_email: input.admin_email,
      inviterResponsable: true,
    });
    const { client_user_id: _clientUserId, ...projetPublic } = projet;
    return NextResponse.json({ ok: true, ...projetPublic }, { status: 201, headers: { "cache-control": "no-store, private" } });
  } catch (error) {
    const message = error instanceof Error ? error.message : "Le nouveau projet n’a pas pu être créé.";
    return NextResponse.json({ error: message }, { status: 502 });
  }
}

/**
 * Reprise d'un deploiement interrompu, sans secret a fournir.
 *
 * ---------------------------------------------------------------------------
 * LES QUATRE REFUS, ET CEUR QU'ILS PROTÈGENT
 * ---------------------------------------------------------------------------
 *   site absent          404 — rien a deployer.
 *   projet complet        409 — un site deja deploye n'a pas besoin d'etre repris :
 *                          c'est le bouton « Renouveler les clés » qui convient.
 *   espace suspendu      409 — coherente avec le chemin de creation.
 *
 * L'echec de la rotation est traite avant la creation :renewer les identifiants
 * d'un site dont on ne peut pas deployer laisserait le client avec des cles
 * fraiches et toujours aucun projet, c'est-a-dire un etat moins Advanced qu'a la
 * premiere tentative.
 */
async function reprendre(
  admin: ReturnType<typeof getAdminClient>,
  config: ConfigurationPrete,
  authorization: { email: string },
  siteId: string,
) {
  const site = await lireSiteLie(admin, siteId);
  if (!site) {
    return NextResponse.json({ error: "Site introuvable." }, { status: 404 });
  }
  if (site.github_repository && site.vercel_project_id) {
    return NextResponse.json(
      { error: "Le projet de ce site est déjà configuré. Utilisez « Renouveler les clés » plutôt que la reprise." },
      { status: 409 },
    );
  }
  if (site.archived_at) {
    return NextResponse.json({ error: "Ce site est archivé. Restaurez-le avant de reprendre son déploiement." }, { status: 409 });
  }
  if (site.tenant?.status === "suspended") {
    return NextResponse.json({ error: "L’espace client de ce site est suspendu." }, { status: 409 });
  }
  const typeSite = z.enum(TYPES_SITE).safeParse(site.site_type);
  if (!typeSite.success) {
    return NextResponse.json({ error: "Le type de site ne peut pas être vérifié." }, { status: 409 });
  }
  if (!adresseCompatibleAvecProjet(site.url, site.name)) {
    return NextResponse.json(
      { error: "L’adresse publique actuelle est conservée. Modifiez-la vers l’adresse Vercel prévue avant de reprendre ce déploiement." },
      { status: 409 },
    );
  }

  const tenantId = site.tenant?.id;
  const adminEmail = tenantId ? await emailResponsable(admin, tenantId) : null;
  if (!adminEmail) {
    return NextResponse.json(
      { error: "Le responsable de cet espace n’est plus rattaché. Réattachez-le avant de reprendre le déploiement." },
      { status: 409 },
    );
  }

  const rotation = await renouvelerIdentifiantsSite(admin, siteId);
  if (!rotation.ok) {
    if (rotation.raison === "site_introuvable") {
      return NextResponse.json({ error: "Site introuvable." }, { status: 404 });
    }
    return NextResponse.json({ error: "Les identifiants du site n’ont pas pu être renouvelés." }, { status: 503 });
  }

  try {
    const projet = await creerProjet(admin, config, authorization, {
      site_id: site.id,
      // Le nom vient de la base et non d'une saisie : la reprise n'a pas de
      // formulaire, et un nom different de celui du site creerait un second
      // depot plutot que de finir le premier.
      site_name: site.name,
      site_type: typeSite.data,
      site_key: rotation.key,
      site_secret: rotation.secret,
      admin_email: adminEmail,
      inviterResponsable: true,
      identifiantsRenouveles: true,
    });
    const { client_user_id: _clientUserId, ...projetPublic } = projet;
    return NextResponse.json(
      { ok: true, ...projetPublic, credential: { key: rotation.key, secret: rotation.secret } },
      { status: 201, headers: { "cache-control": "no-store, private" } },
    );
  } catch (error) {
    const message = error instanceof Error ? error.message : "Le projet n’a pas pu être créé.";
    return NextResponse.json({ error: message }, { status: 502 });
  }
}
