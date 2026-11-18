import { NextResponse } from "next/server";
import { z } from "zod";

import { journaliserAction } from "@/lib/admin-journal";
import { exigerReauthentification } from "@/lib/admin-step-up-http";
import { jetonsSite } from "@/lib/comptes-fournisseurs";
import { requirePlatformPermission } from "@/lib/platform-admin-auth";
import { getAdminClient } from "@/lib/supabase-admin";
import { siteEstProtege } from "@/lib/site-critical";

const LIBELLE_ETAT_SUPPRESSION: Record<string, string> = {
  en_attente: "en attente",
  en_cours: "en cours",
  termine: "terminee",
  ignore: "ignoree",
  echec: "echec",
};

/** Codes d'etat de l'etape en FR, sans changer les libelles serveur. */
function libelleEtatSuppression(statut: string | null | undefined): string {
  return (statut && LIBELLE_ETAT_SUPPRESSION[statut]) ?? statut ?? "";
}

export const maxDuration = 300;

const schema = z.object({
  site_id: z.string().uuid(),
  confirmation: z.string().trim().min(2).max(120),
  portee: z.enum(["site", "client"]).default("client"),
  conserver_projet_vercel: z.boolean().optional().default(false),
  supprimer_projet_vercel: z.boolean().optional(),
  action_depot_github: z.enum(["supprimer", "archiver", "conserver"]).default("supprimer"),
  supprimer_donnees: z.boolean().default(true),
});

const API_GITHUB = "https://api.github.com";
const API_VERCEL = "https://api.vercel.com";
const DELAI_REQUETE_MS = 8_000;
const MAX_SITES_CLIENT = 100;
const TAILLE_PAGE_DEPLOIEMENTS = 100;
const MAX_DEPLOIEMENTS_PROJET = 5_000;
const TAILLE_PAGE_SITES_DEPOT = 100;
type AdminClient = ReturnType<typeof getAdminClient>;

type RessourceSite = {
  id: string;
  name: string;
  archived_at: string | null;
  tenant_id: string | null;
  github_repository: string | null;
  vercel_project_id: string | null;
  protected: boolean | null;
};

type IdentifiantsFournisseur = { token: string; teamId: string | null };
type EtapeSuppression = {
  id: "verification" | "github" | "vercel" | "donnees";
  libelle: string;
  statut: "en_attente" | "en_cours" | "termine" | "ignore" | "echec";
  detail?: string;
};

class ErreurSuppressionRessource extends Error {
  constructor(
    readonly fournisseur: "GitHub" | "Vercel",
    readonly operation: "dépôt" | "projet" | "déploiement",
    readonly status?: number,
    readonly ressource?: string,
  ) {
    super(`${fournisseur} ${operation}${status ? ` HTTP ${status}` : " indisponible"}`);
  }
}

function messageEchecSuppression(error: unknown): string {
  if (!(error instanceof ErreurSuppressionRessource)) {
    return "La suppression GitHub ou Vercel a échoué. Le site reste archivé ; vérifiez la connexion puis réessayez.";
  }
  if (error.status === 401 || error.status === 403) {
    return error.fournisseur === "GitHub"
      ? `GitHub refuse l’opération${error.ressource ? ` sur le dépôt « ${error.ressource} »` : ""}. Le compte connecté doit avoir un accès administrateur au dépôt et le jeton doit autoriser « Administration : écriture ». Corrigez la connexion GitHub puis relancez l’action.`
      : "Vercel refuse la suppression. Vérifiez que le compte connecté a accès au projet et à l’équipe associée.";
  }
  if (error.status === 429) {
    return `${error.fournisseur} limite temporairement les suppressions. Attendez quelques minutes puis réessayez.`;
  }
  return `La suppression de ${error.operation} sur ${error.fournisseur} a échoué${error.status ? ` (HTTP ${error.status})` : ""}. Le site reste archivé ; vérifiez la connexion puis réessayez.`;
}

async function lireIdentifiantsFournisseurSite(
  siteId: string,
  fournisseur: "github" | "vercel",
): Promise<IdentifiantsFournisseur | null> {
  const acces = await jetonsSite(siteId);
  if (acces.erreur) throw new Error(acces.erreur);
  const token = fournisseur === "github" ? acces.githubToken : acces.vercelToken;
  if (!token) return null;
  return {
    token,
    teamId: fournisseur === "vercel" ? acces.vercelTeamId ?? null : null,
  };
}

function urlProjetVercel(projectId: string, teamId: string | null): URL {
  const url = new URL(`${API_VERCEL}/v9/projects/${encodeURIComponent(projectId)}`);
  if (teamId) url.searchParams.set("teamId", teamId);
  return url;
}

function depotGitHub(value: string): { owner: string; repo: string } {
  const [owner, repo, extra] = value.split("/");
  if (
    extra !== undefined ||
    !owner ||
    !repo ||
    !/^[A-Za-z0-9_.-]+$/.test(owner) ||
    !/^[A-Za-z0-9_.-]+$/.test(repo)
  ) {
    throw new Error("Un dépôt GitHub associé au site est invalide.");
  }
  return { owner, repo };
}

async function depotGitHubUtiliseAilleurs(
  admin: AdminClient,
  depot: string,
  exclusion: { siteId: string } | { tenantId: string },
): Promise<boolean> {
  const depotNormalise = depot.toLowerCase();
  let debut = 0;

  while (true) {
    let requete = admin
      .from("sites")
      .select("id,github_repository")
      .ilike("github_repository", depot);
    requete = "siteId" in exclusion
      ? requete.neq("id", exclusion.siteId)
      : requete.neq("tenant_id", exclusion.tenantId);
    const { data, error } = await requete
      .order("id", { ascending: true })
      .range(debut, debut + TAILLE_PAGE_SITES_DEPOT - 1);
    if (error) throw new Error("Les rattachements du dépôt GitHub ne peuvent pas être vérifiés.");

    const sites = data ?? [];
    if (sites.some((site) => (
      typeof site.github_repository === "string" &&
      site.github_repository.toLowerCase() === depotNormalise
    ))) {
      return true;
    }
    if (sites.length < TAILLE_PAGE_SITES_DEPOT) return false;
    debut += TAILLE_PAGE_SITES_DEPOT;
  }
}

async function lireDepotGitHub(
  depot: { owner: string; repo: string },
  token: string,
): Promise<boolean> {
  const response = await fetch(
    `${API_GITHUB}/repos/${encodeURIComponent(depot.owner)}/${encodeURIComponent(depot.repo)}`,
    {
      headers: {
        Accept: "application/vnd.github+json",
        Authorization: `Bearer ${token}`,
        "X-GitHub-Api-Version": "2022-11-28",
      },
      cache: "no-store",
      signal: AbortSignal.timeout(DELAI_REQUETE_MS),
    },
  );
  if (response.status === 404) return false;
  if (!response.ok) {
    await response.body?.cancel();
    if (response.status === 401 || response.status === 403 || response.status === 429) {
      throw new ErreurSuppressionRessource("GitHub", "dépôt", response.status);
    }
    throw new Error("Le dépôt GitHub n’a pas pu être vérifié.");
  }
  const repository = await response.json().catch(() => null) as { full_name?: unknown } | null;
  if (
    typeof repository?.full_name !== "string" ||
    repository.full_name.toLowerCase() !== `${depot.owner}/${depot.repo}`.toLowerCase()
  ) {
    throw new Error("Le dépôt GitHub retourné ne correspond pas au site.");
  }
  return true;
}

async function lireProjetVercel(projectId: string, token: string, teamId: string | null): Promise<boolean> {
  const response = await fetch(urlProjetVercel(projectId, teamId), {
    headers: { Authorization: `Bearer ${token}` },
    cache: "no-store",
    signal: AbortSignal.timeout(DELAI_REQUETE_MS),
  });
  if (response.status === 404) return false;
  if (!response.ok) {
    await response.body?.cancel();
    if (response.status === 401 || response.status === 403 || response.status === 429) {
      throw new ErreurSuppressionRessource("Vercel", "projet", response.status);
    }
    throw new Error("Le projet Vercel n’a pas pu être vérifié.");
  }
  const project = await response.json().catch(() => null) as { id?: unknown } | null;
  if (project?.id !== projectId) {
    throw new Error("Le projet Vercel retourné ne correspond pas au site.");
  }
  return true;
}

async function supprimerDepotGitHub(
  depot: { owner: string; repo: string },
  token: string,
): Promise<void> {
  const response = await fetch(
    `${API_GITHUB}/repos/${encodeURIComponent(depot.owner)}/${encodeURIComponent(depot.repo)}`,
    {
      method: "DELETE",
      headers: {
        Accept: "application/vnd.github+json",
        Authorization: `Bearer ${token}`,
        "X-GitHub-Api-Version": "2022-11-28",
      },
      cache: "no-store",
      signal: AbortSignal.timeout(DELAI_REQUETE_MS),
    },
  );
  await response.body?.cancel();
  if (response.status !== 204 && response.status !== 404 && response.status !== 410) {
    throw new ErreurSuppressionRessource(
      "GitHub",
      "dépôt",
      response.status,
      `${depot.owner}/${depot.repo}`,
    );
  }
}

async function archiverDepotGitHub(
  depot: { owner: string; repo: string },
  token: string,
): Promise<void> {
  const response = await fetch(
    `${API_GITHUB}/repos/${encodeURIComponent(depot.owner)}/${encodeURIComponent(depot.repo)}`,
    {
      method: "PATCH",
      headers: {
        Accept: "application/vnd.github+json",
        Authorization: `Bearer ${token}`,
        "X-GitHub-Api-Version": "2022-11-28",
        "Content-Type": "application/json",
      },
      body: JSON.stringify({ archived: true }),
      cache: "no-store",
      signal: AbortSignal.timeout(DELAI_REQUETE_MS),
    },
  );
  const depotModifie = await response.json().catch(() => null) as { archived?: unknown } | null;
  if (!response.ok || depotModifie?.archived !== true) {
    await response.body?.cancel();
    throw new ErreurSuppressionRessource("GitHub", "dépôt", response.status, `${depot.owner}/${depot.repo}`);
  }
}

async function lireProjetVercelDetail(
  projectId: string,
  token: string,
  teamId: string | null,
): Promise<{
  id: string;
  name: string | null;
  framework: string | null;
  nodeVersion: string | null;
  paused: boolean | null;
  ssoProtection: unknown;
  createdAt: number | null;
} | null> {
  const response = await fetch(urlProjetVercel(projectId, teamId), {
    headers: { Authorization: `Bearer ${token}` },
    cache: "no-store",
    signal: AbortSignal.timeout(DELAI_REQUETE_MS),
  });
  if (response.status === 404 || response.status === 410) {
    await response.body?.cancel();
    return null;
  }
  if (!response.ok) {
    await response.body?.cancel();
    if (response.status === 401 || response.status === 403 || response.status === 429) {
      throw new ErreurSuppressionRessource("Vercel", "projet", response.status);
    }
    throw new Error("Le projet Vercel n’a pas pu être vérifié.");
  }
  const project = await response.json().catch(() => null) as {
    id?: unknown;
    name?: unknown;
    framework?: unknown;
    nodeVersion?: unknown;
    paused?: unknown;
    ssoProtection?: unknown;
    createdAt?: unknown;
  } | null;
  if (!project || project.id !== projectId) {
    throw new Error("Le projet Vercel retourné ne correspond pas au site.");
  }
  return {
    id: projectId,
    name: typeof project.name === "string" ? project.name : null,
    framework: typeof project.framework === "string" ? project.framework : null,
    nodeVersion: typeof project.nodeVersion === "string" ? project.nodeVersion : null,
    paused: typeof project.paused === "boolean" ? project.paused : null,
    ssoProtection: project.ssoProtection ?? null,
    createdAt: typeof project.createdAt === "number" ? project.createdAt : null,
  };
}

/** Noms et cibles des variables d environnement, jamais les valeurs. */
async function lireNomsVariablesProjet(
  projectId: string,
  token: string,
  teamId: string | null,
): Promise<{ key: string; type: string | null; target: unknown }[]> {
  const url = new URL(`${API_VERCEL}/v10/projects/${encodeURIComponent(projectId)}/env`);
  if (teamId) url.searchParams.set("teamId", teamId);
  const response = await fetch(url, {
    headers: { Authorization: `Bearer ${token}` },
    cache: "no-store",
    signal: AbortSignal.timeout(DELAI_REQUETE_MS),
  });
  if (!response.ok) {
    await response.body?.cancel();
    return [];
  }
  const payload = await response.json().catch(() => null) as { envs?: { key?: unknown; type?: unknown; target?: unknown }[] } | null;
  if (!Array.isArray(payload?.envs)) return [];
  return payload.envs
    .filter((entree): entree is { key: string } & typeof entree => typeof entree.key === "string")
    .map((entree) => ({
      key: entree.key,
      type: typeof entree.type === "string" ? entree.type : null,
      target: entree.target ?? null,
    }));
}

/**
 * Refus systematique de toute suppression touchant un projet protege
 * (plateforme, vitrine, projet marque protected en base, ou reference de la
 * variable MGS_PROTECTED_PROJECTS). Fail-closed : illisible = refus.
 */
async function verifierProtectionAvantSuppression(
  admin: AdminClient,
  sites: { id: string; vercel_project_id: string | null; protected?: boolean | null; name?: string }[],
): Promise<string | null> {
  for (const site of sites) {
    if (site.protected === true) {
      return `Le site « ${site.name ?? site.id} » est marqué protégé en base : suspension et suppression refusées.`;
    }
    if (!site.vercel_project_id) continue;
    const identifiants = await lireIdentifiantsFournisseurSite(site.id, "vercel").catch(() => null);
    if (!identifiants) {
      return "La vérification de la protection Vercel est impossible (jeton du site absent) ; rien n’a été modifié.";
    }
    let protege: boolean;
    try {
      const projet = await lireProjetVercelDetail(site.vercel_project_id, identifiants.token, identifiants.teamId);
      protege = await siteEstProtege(admin, { protected: null, url: null }, projet?.name ?? null);
    } catch (error) {
      const diagnostic = error instanceof ErreurSuppressionRessource
        ? `Vercel HTTP ${error.status ?? "inconnu"}`
        : error instanceof Error ? error.message : "erreur Vercel";
      return `La vérification de la protection du projet est impossible (${diagnostic}) ; rien n’a été modifié.`;
    }
    if (protege) {
      return "Le projet Vercel est protégé (plateforme ou vitrine MindGraphix). Suspension et suppression refusées.";
    }
  }
  return null;
}

/**
 * Export prealable a toute suppression definitive. Embarque les lignes du
 * site et du tenant, la configuration Vercel assainie (framework, node,
 * paused, ssoProtection), les noms des variables (jamais les valeurs), les
 * depots relies et des compteurs des donnees liees. Si l'insertion echoue,
 * l'appelant doit s'arreter : rien n'est supprime sans sauvegarde.
 */
async function creerSauvegardeAvantSuppression(
  admin: AdminClient,
  sites: { id: string; name: string; tenant_id: string; github_repository: string | null; vercel_project_id: string | null; protected?: boolean | null }[],
  tenantId: string,
  auteur: string,
): Promise<string | null> {
  try {
    const fullSites = await admin.from("sites").select("*").in("id", sites.map((site) => site.id));
    const tenant = await admin.from("tenants").select("*").eq("id", tenantId).maybeSingle();
    const projets: unknown[] = [];
    for (const site of sites) {
      if (!site.vercel_project_id) continue;
      const identifiants = await lireIdentifiantsFournisseurSite(site.id, "vercel").catch(() => null);
      if (!identifiants) {
        projets.push({ project_id: site.vercel_project_id, erreur_jeton: true });
        continue;
      }
      const [projet, variables] = await Promise.all([
        lireProjetVercelDetail(site.vercel_project_id, identifiants.token, identifiants.teamId).catch(() => null),
        lireNomsVariablesProjet(site.vercel_project_id, identifiants.token, identifiants.teamId).catch(() => []),
      ]);
      projets.push({ project_id: site.vercel_project_id, projet, variables });
    }
    const credentials = await admin
      .from("site_credentials")
      .select("key_id,created_at,revoked_at")
      .in("site_id", sites.map((site) => site.id));

    const compteurs: Record<string, number | null> = {};
    const tables: [string, "site_id" | "tenant_id", string][] = [
      ["tickets", "site_id", sites[0]?.id ?? ""],
      ["leads", "site_id", sites[0]?.id ?? ""],
      ["customer_activity", "site_id", sites[0]?.id ?? ""],
      ["factures", "site_id", sites[0]?.id ?? ""],
      ["agency_requests", "tenant_id", tenantId],
      ["agency_quotes", "tenant_id", tenantId],
      ["agency_invoices", "tenant_id", tenantId],
    ];
    // Sept comptages independants : ils partent ensemble. Chaque comptage
    // garde sa tolerance (une table absente devient `null`, pas une erreur),
    // donc Promise.allSettled ne peut pas echouer ; `compteurs` garde
    // l'ordre des tables declarees.
    const compteursTables = await Promise.allSettled(
      tables.map(async ([table, colonne, valeur]) => {
        if (!valeur) return null;
        try {
          const { count } = await admin.from(table).select("id", { count: "exact", head: true }).eq(colonne, valeur);
          return count ?? 0;
        } catch {
          return null; // table absente ou illisible : on journalise, on ne bloque pas la suppression
        }
      }),
    );
    for (const [index, [table]] of tables.entries()) {
      const resultat = compteursTables[index];
      compteurs[table] = resultat?.status === "fulfilled" ? resultat.value : null;
    }

    const charge = {
      sites: fullSites.data ?? sites,
      tenant: tenant.data ?? null,
      projets_vercel: projets,
      depots_github: sites.map((site) => site.github_repository).filter(Boolean),
      credentials_cles: credentials.data ?? [],
      compteurs,
      exporte_le: new Date().toISOString(),
    };
    let payload = JSON.stringify(charge);
    if (payload.length > 4_000_000) {
      charge.compteurs = {};
      charge.credentials_cles = [];
      payload = JSON.stringify({ ...charge, tronque: true });
    }
    const { data, error } = await admin
      .from("site_deletion_backups")
      .insert({
        site_id: sites[0]?.id ?? tenantId,
        site_name: sites[0]?.name ?? tenant.data?.name ?? "espace",
        tenant_id: tenantId,
        payload: charge,
        created_by: auteur,
      })
      .select("id")
      .single();
    if (error || !data) {
      console.error("[mgs-admin-suppression] Sauvegarde prealable impossible.", error?.message);
      return null;
    }
    return String((data as { id: string }).id);
  } catch (error) {
    console.error(
      "[mgs-admin-suppression] Sauvegarde prealable impossible.",
      error instanceof Error ? error.message : error,
    );
    return null;
  }
}

async function supprimerProjetVercel(
  projectId: string,
  token: string,
  teamId: string | null,
): Promise<void> {
  const response = await fetch(urlProjetVercel(projectId, teamId), {
    method: "DELETE",
    headers: { Authorization: `Bearer ${token}` },
    cache: "no-store",
    signal: AbortSignal.timeout(DELAI_REQUETE_MS),
  });
  await response.body?.cancel();
  if (!response.ok && response.status !== 404 && response.status !== 410) {
    throw new ErreurSuppressionRessource("Vercel", "projet", response.status);
  }
  // Verification : le projet doit renvoyer 404/410 apres suppression. Un
  // projet encore present apres DELETE est un echec, pas un succes : on
  // arrete ici pour ne pas effacer la base en croyant le projet parti.
  for (let essai = 0; essai < 4; essai += 1) {
    await new Promise((resolve) => setTimeout(resolve, 1_500));
    const relance = await fetch(urlProjetVercel(projectId, teamId), {
      headers: { Authorization: `Bearer ${token}` },
      cache: "no-store",
      signal: AbortSignal.timeout(DELAI_REQUETE_MS),
    });
    if (relance.status === 404 || relance.status === 410) {
      await relance.body?.cancel();
      return;
    }
    await relance.body?.cancel();
  }
  throw new ErreurSuppressionRessource("Vercel", "projet", 409);
}

async function lireDeploiementsVercel(
  projectId: string,
  token: string,
  teamId: string | null,
): Promise<string[]> {
  const identifiants = new Set<string>();
  let curseur: number | null = null;
  const schemaPage = z.object({
    deployments: z.array(z.object({
      uid: z.string().min(1),
      projectId: z.string(),
      deleted: z.union([z.number(), z.string().regex(/^\d+$/)]).nullable().optional(),
    })),
    pagination: z.object({
      next: z.union([z.number(), z.string().regex(/^\d+$/)]).nullable().optional(),
    }).optional(),
  });

  for (let page = 0; page < MAX_DEPLOIEMENTS_PROJET / TAILLE_PAGE_DEPLOIEMENTS; page += 1) {
    const url = new URL(`${API_VERCEL}/v7/deployments`);
    url.searchParams.set("projectId", projectId);
    url.searchParams.set("limit", String(TAILLE_PAGE_DEPLOIEMENTS));
    if (curseur !== null) url.searchParams.set("until", String(curseur));
    if (teamId) url.searchParams.set("teamId", teamId);

    const response = await fetch(url, {
      headers: { Authorization: `Bearer ${token}` },
      cache: "no-store",
      signal: AbortSignal.timeout(DELAI_REQUETE_MS),
    });
    if (!response.ok) {
      await response.body?.cancel();
      if (response.status === 401 || response.status === 403 || response.status === 429) {
        throw new ErreurSuppressionRessource("Vercel", "déploiement", response.status);
      }
      throw new Error("Vercel n’a pas permis de lister les déploiements du projet.");
    }

    const resultat = schemaPage.safeParse(await response.json().catch(() => null));
    if (!resultat.success) {
      throw new Error("La liste des déploiements Vercel est illisible.");
    }
    for (const deploiement of resultat.data.deployments) {
      if (deploiement.projectId !== projectId) {
        throw new Error("Vercel a retourné un déploiement qui ne correspond pas au projet.");
      }
      const supprimeLe = typeof deploiement.deleted === "string"
        ? Number(deploiement.deleted)
        : deploiement.deleted;
      if (typeof supprimeLe !== "number" || supprimeLe <= 0) {
        identifiants.add(deploiement.uid);
      }
      if (identifiants.size > MAX_DEPLOIEMENTS_PROJET) {
        throw new Error("Le projet dépasse la limite de déploiements supprimable en une seule opération.");
      }
    }

    const curseurSuivant = resultat.data.pagination?.next;
    const suivant = typeof curseurSuivant === "string" ? Number(curseurSuivant) : curseurSuivant;
    if (typeof suivant !== "number" || !Number.isSafeInteger(suivant) || suivant <= 0) {
      return [...identifiants];
    }
    if (curseur !== null && suivant >= curseur) {
      throw new Error("La pagination des déploiements Vercel n’a pas avancé.");
    }
    curseur = suivant;
  }

  throw new Error("Le projet dépasse la limite de pages de déploiements traitable.");
}

async function supprimerDeploiementVercel(
  deploiementId: string,
  token: string,
  teamId: string | null,
): Promise<void> {
  const url = new URL(`${API_VERCEL}/v13/deployments/${encodeURIComponent(deploiementId)}`);
  if (teamId) url.searchParams.set("teamId", teamId);
  const response = await fetch(url, {
    method: "DELETE",
    headers: { Authorization: `Bearer ${token}` },
    cache: "no-store",
    signal: AbortSignal.timeout(DELAI_REQUETE_MS),
  });
  await response.body?.cancel();
  if (!response.ok && response.status !== 404 && response.status !== 410) {
    throw new ErreurSuppressionRessource("Vercel", "déploiement", response.status);
  }
}

function reponseErreur(message: string, status: number, etapes?: EtapeSuppression[]) {
  const progression = etapes?.length
    ? ` Progression : ${etapes
        .map((etape) => `${etape.libelle} — ${etape.detail ?? libelleEtatSuppression(etape.statut)}`)
        .join(" · ")}.`
    : "";
  return NextResponse.json({ error: `${message}${progression}`, etapes }, {
    status,
    headers: { "cache-control": "no-store, private" },
  });
}

/**
 * Supprime un espace archive, ses sites lies et leurs ressources GitHub/Vercel.
 *
 * L'action est reservee au superadministrateur et demande une authentification
 * recente. Les projets externes sont verifies avant suppression, puis la base
 * est effacee par une fonction SQL transactionnelle. Une erreur apres une
 * suppression externe laisse les lignes archivees en place : l'operation peut
 * etre relancee, les ressources deja absentes etant traitees de façon idempotente.
 */
export async function POST(request: Request) {
  const authorization = await requirePlatformPermission(request, "sites.manage");
  if ("response" in authorization) return authorization.response;
  if (authorization.role !== "owner") {
    return reponseErreur("Seul le superadministrateur peut supprimer un site ou un espace client.", 403);
  }

  const reauthentification = await exigerReauthentification(request, authorization.email);
  if (reauthentification) return reauthentification;

  const corps = schema.safeParse(await request.json().catch(() => null));
  if (!corps.success) return reponseErreur("Site ou confirmation invalide.", 400);
  if (corps.data.conserver_projet_vercel && corps.data.portee !== "site") {
    return reponseErreur("La conservation Vercel ne s’applique qu’à la suppression d’un site.", 400);
  }
  if (
    corps.data.conserver_projet_vercel &&
    corps.data.supprimer_projet_vercel === true
  ) {
    return reponseErreur("Choisissez soit de supprimer le projet Vercel, soit de le conserver.", 400);
  }
  const projetVercelASupprimer = corps.data.supprimer_projet_vercel ?? !corps.data.conserver_projet_vercel;
  if (corps.data.portee === "client" && (
    !projetVercelASupprimer ||
    corps.data.action_depot_github !== "supprimer" ||
    !corps.data.supprimer_donnees
  )) {
    return reponseErreur("Les options indépendantes sont disponibles pour la suppression d’un site, pas d’un espace client.", 400);
  }

  const admin = getAdminClient();
  const { data: cible, error: erreurCible } = await admin
    .from("sites")
    .select("id,tenant_id,name,archived_at,github_repository,vercel_project_id,protected,tenant:tenants!inner(id,name,slug)")
    .eq("id", corps.data.site_id)
    .maybeSingle();
  if (erreurCible) {
    console.error("[mgs-admin-suppression] Lecture du site impossible.", erreurCible.code);
    return reponseErreur("Le site ne peut pas être vérifié.", 503);
  }

  const espace = Array.isArray(cible?.tenant) ? cible.tenant[0] : cible?.tenant;
  if (
    !cible ||
    typeof cible.tenant_id !== "string" ||
    !espace ||
    espace.id !== cible.tenant_id
  ) {
    return reponseErreur("Site ou espace client introuvable.", 404);
  }

  if (corps.data.portee === "site") {
    const conserverProjetVercel = !projetVercelASupprimer;
    const actionDepotGithub = corps.data.action_depot_github;
    const supprimerDonnees = corps.data.supprimer_donnees;
    if (!projetVercelASupprimer && actionDepotGithub === "conserver" && !supprimerDonnees) {
      return reponseErreur("Aucune étape n’est sélectionnée. Archivez le site si vous souhaitez simplement le conserver.", 400);
    }
    if (cible.archived_at === null) {
      return reponseErreur("Archivez d’abord ce site avant de le supprimer définitivement.", 409);
    }
    if (typeof cible.name !== "string" || corps.data.confirmation !== cible.name) {
      return reponseErreur("Le nom du site ne correspond pas.", 400);
    }

    // Protection des projets critiques, puis sauvegarde prealable complete.
    // Aucune de ces deux etapes ne reussit = rien n'est supprime.
    let motifProtection: string | null = null;
    try {
      motifProtection = await verifierProtectionAvantSuppression(admin, [{
        id: cible.id,
        name: cible.name,
        vercel_project_id: cible.vercel_project_id,
        protected: (cible as { protected?: boolean | null }).protected ?? null,
      }]);
    } catch (error) {
      console.error("[mgs-admin-suppression] Vérification de protection impossible.", error);
      return reponseErreur("La vérification de la protection du projet est impossible ; rien n’a été modifié.", 503);
    }
    if (motifProtection) return reponseErreur(motifProtection, 409);
    const sauvegardeIdSite = await creerSauvegardeAvantSuppression(admin, [{
      id: cible.id,
      name: cible.name,
      tenant_id: cible.tenant_id,
      github_repository: cible.github_repository,
      vercel_project_id: cible.vercel_project_id,
      protected: (cible as { protected?: boolean | null }).protected ?? null,
    }], cible.tenant_id, authorization.email);
    if (!sauvegardeIdSite) {
      return reponseErreur("La sauvegarde préalable a échoué ; rien n’a été supprimé.", 503);
    }
    await journaliserAction(admin, authorization.email, {
      action: "site_suppression_sauvegarde",
      cible: "sites",
      cible_id: cible.id,
      detail: { backup_id: sauvegardeIdSite, tenant_id: cible.tenant_id },
    });

    const etapes: EtapeSuppression[] = [
      { id: "verification", libelle: "Vérification des ressources", statut: "en_cours" },
      { id: "github", libelle: "GitHub", statut: "en_attente" },
      { id: "vercel", libelle: "Vercel", statut: "en_attente" },
      { id: "donnees", libelle: "Données de la plateforme", statut: "en_attente" },
    ];
    const mettreAJourEtape = (
      id: EtapeSuppression["id"],
      statut: EtapeSuppression["statut"],
      detail?: string,
    ) => {
      const etape = etapes.find((entree) => entree.id === id);
      if (etape) {
        etape.statut = statut;
        if (detail) etape.detail = detail;
      }
    };

    let depotPartage = false;
    const usagesVercel = cible.vercel_project_id && projetVercelASupprimer
      ? await admin
          .from("sites")
          .select("id")
          .neq("id", cible.id)
          .eq("vercel_project_id", cible.vercel_project_id)
          .limit(1)
      : { data: [], error: null };
    try {
      if (cible.github_repository && actionDepotGithub !== "conserver") {
        depotPartage = await depotGitHubUtiliseAilleurs(admin, cible.github_repository, { siteId: cible.id });
      }
    } catch (error) {
      console.error("[mgs-admin-suppression] Vérification des ressources du site impossible.", {
        github: error instanceof Error ? error.message : "erreur inconnue",
        vercel: usagesVercel.error?.code,
      });
      return reponseErreur("Les ressources du site ne peuvent pas être vérifiées.", 503, etapes);
    }
    if (usagesVercel.error) {
      console.error("[mgs-admin-suppression] Vérification des ressources du site impossible.", {
        vercel: usagesVercel.error.code,
      });
      return reponseErreur("Les ressources du site ne peuvent pas être vérifiées.", 503, etapes);
    }
    const projetPartage = Boolean(usagesVercel.data?.length);
    let depot: { owner: string; repo: string } | null = null;
    if (cible.github_repository && actionDepotGithub !== "conserver" && !depotPartage) {
      try {
        depot = depotGitHub(cible.github_repository);
      } catch (error) {
        return reponseErreur(
          error instanceof Error ? error.message : "Le dépôt GitHub est invalide.",
          409,
        );
      }
    }

    let identifiantsGitHub: IdentifiantsFournisseur | null = null;
    let identifiantsVercel: IdentifiantsFournisseur | null = null;
    try {
      if (depot) identifiantsGitHub = await lireIdentifiantsFournisseurSite(cible.id, "github");
      if (cible.vercel_project_id && !projetPartage && projetVercelASupprimer) {
        identifiantsVercel = await lireIdentifiantsFournisseurSite(cible.id, "vercel");
      }
    } catch (error) {
      console.error("[mgs-admin-suppression] Lecture des connexions fournisseur impossible.", error);
      return reponseErreur("Les connexions GitHub ou Vercel du site ne peuvent pas être vérifiées.", 503, etapes);
    }

    if (
      (depot && !identifiantsGitHub) ||
      (cible.vercel_project_id && !projetPartage && projetVercelASupprimer && !identifiantsVercel)
    ) {
      return reponseErreur("Les accès GitHub ou Vercel nécessaires à l’opération ne sont pas configurés.", 503, etapes);
    }

    let depotExiste = false;
    let projetExiste = false;
    let depotTraite = false;
    let depotSupprime = false;
    let depotArchive = false;
    let projetTraite = false;
    let projetSupprime = false;
    let deploiements: string[] = [];
    let deploiementsTraites = 0;
    try {
      if (depot && identifiantsGitHub) {
        depotExiste = await lireDepotGitHub(depot, identifiantsGitHub.token);
      }
      if (cible.vercel_project_id && !projetPartage && projetVercelASupprimer) {
        const identifiants = identifiantsVercel!;
        projetExiste = await lireProjetVercel(
          cible.vercel_project_id,
          identifiants.token,
          identifiants.teamId,
        );
        if (projetExiste) {
          deploiements = await lireDeploiementsVercel(
            cible.vercel_project_id,
            identifiants.token,
            identifiants.teamId,
          );
        }
      }
    } catch (error) {
      console.error("[mgs-admin-suppression] Vérification externe du site impossible.", error);
      mettreAJourEtape("verification", "echec", error instanceof Error ? error.message : "Vérification impossible.");
      return reponseErreur("Les ressources du site n’ont pas pu être vérifiées. Aucune suppression externe n’a commencé.", 503, etapes);
    }

    mettreAJourEtape("verification", "termine", "Accès, rattachements et confirmation vérifiés.");
    try {
      mettreAJourEtape("github", "en_cours", actionDepotGithub === "conserver"
        ? "Conservation demandée."
        : depotPartage
          ? "Conservation : dépôt partagé avec un autre site."
          : actionDepotGithub === "archiver" ? "Archivage demandé." : "Suppression demandée.");
      if (actionDepotGithub !== "conserver" && !depotPartage && depot) {
        if (depotExiste && identifiantsGitHub) {
          if (actionDepotGithub === "archiver") {
            await archiverDepotGitHub(depot, identifiantsGitHub.token);
            depotArchive = true;
            mettreAJourEtape("github", "termine", `Dépôt ${depot.owner}/${depot.repo} archivé.`);
          } else {
            await supprimerDepotGitHub(depot, identifiantsGitHub.token);
            depotTraite = true;
            depotSupprime = true;
            mettreAJourEtape("github", "termine", `Dépôt ${depot.owner}/${depot.repo} supprimé.`);
          }
        } else {
          depotTraite = actionDepotGithub === "supprimer";
          mettreAJourEtape("github", "termine", "Dépôt déjà absent.");
        }
      } else {
        mettreAJourEtape("github", "ignore", depotPartage ? "Dépôt partagé, conservé." : "Dépôt conservé selon l’option choisie.");
      }

      mettreAJourEtape("vercel", "en_cours", conserverProjetVercel
        ? "Conservation demandée."
        : projetPartage
          ? "Conservation : projet partagé avec un autre site."
          : "Suppression demandée.");
      if (projetVercelASupprimer && !projetPartage && cible.vercel_project_id) {
        if (projetExiste && identifiantsVercel) {
          for (const deploiementId of deploiements) {
            await supprimerDeploiementVercel(
              deploiementId,
              identifiantsVercel.token,
              identifiantsVercel.teamId,
            );
            deploiementsTraites += 1;
            mettreAJourEtape("vercel", "en_cours", `${deploiementsTraites}/${deploiements.length} déploiement(s) supprimé(s).`);
          }
          await supprimerProjetVercel(
            cible.vercel_project_id,
            identifiantsVercel.token,
            identifiantsVercel.teamId,
          );
          projetTraite = true;
          projetSupprime = true;
          mettreAJourEtape("vercel", "termine", `Projet et ${deploiementsTraites} déploiement(s) supprimés.`);
        } else {
          projetTraite = true;
          mettreAJourEtape("vercel", "termine", "Projet déjà absent.");
        }
      } else {
        mettreAJourEtape("vercel", "ignore", projetPartage ? "Projet partagé, conservé." : "Projet conservé selon l’option choisie.");
      }

      mettreAJourEtape("donnees", "en_cours", supprimerDonnees
        ? "Suppression des données du site."
        : "Conservation des données du site.");
      if (supprimerDonnees) {
        const { error: erreurSuppressionSite } = await admin.rpc(
          "supprimer_site_archive_definitivement",
          { p_site_id: cible.id },
        );
        if (erreurSuppressionSite) {
          console.error("[mgs-admin-suppression] Suppression transactionnelle du site impossible.", erreurSuppressionSite.code);
          mettreAJourEtape("donnees", "echec", "La base n’a pas confirmé la suppression.");
          await journaliserAction(admin, authorization.email, {
            action: "site_suppression_echec",
            cible: "sites",
            cible_id: cible.id,
            avant: { nom: cible.name, tenant_id: cible.tenant_id },
            apres: null,
            detail: { etapes, erreur: "suppression base non confirmée" },
          });
          return reponseErreur("Les ressources externes ont été traitées, mais la suppression des données en base a échoué. Vérifiez l’état partiel avant de réessayer.", 503, etapes);
        }
        mettreAJourEtape("donnees", "termine", "Données de plateforme supprimées.");
      } else {
        const references: Record<string, null> = {};
        if (depotTraite && !depotArchive && !depotPartage) references.github_repository = null;
        if (projetTraite && !projetPartage) references.vercel_project_id = null;
        if (Object.keys(references).length > 0) {
          const { data: siteMisAJour, error: erreurReferences } = await admin
            .from("sites")
            .update(references)
            .eq("id", cible.id)
            .not("archived_at", "is", null)
            .select("id")
            .maybeSingle();
          if (erreurReferences || !siteMisAJour) {
            console.error("[mgs-admin-suppression] Références externes non réconciliées.", erreurReferences?.code);
            mettreAJourEtape("donnees", "echec", "Les ressources ont été traitées, mais leurs références en base restent à réconcilier.");
            await journaliserAction(admin, authorization.email, {
              action: "site_suppression_echec",
              cible: "sites",
              cible_id: cible.id,
              avant: { nom: cible.name, tenant_id: cible.tenant_id },
              apres: null,
              detail: { etapes, erreur: "références de ressources non réconciliées" },
            });
            return reponseErreur("Les ressources externes ont été traitées, mais leurs références en base n’ont pas pu être réconciliées.", 503, etapes);
          }
        }
        mettreAJourEtape("donnees", "termine", Object.keys(references).length
          ? "Données conservées ; les références des ressources supprimées ont été retirées."
          : "Données et ressources conservées selon les options.");
      }
    } catch (error) {
      console.error("[mgs-admin-suppression] Suppression du site incomplète.", error);
      const etapeEnCours = etapes.find((etape) => etape.statut === "en_cours" && etape.id !== "verification");
      if (etapeEnCours) {
        mettreAJourEtape(etapeEnCours.id, "echec", error instanceof Error ? error.message : "Étape échouée.");
      }
      await journaliserAction(admin, authorization.email, {
        action: "site_suppression_echec",
        cible: "sites",
        cible_id: cible.id,
        avant: { nom: cible.name, tenant_id: cible.tenant_id },
        apres: null,
        detail: { etapes, erreur: messageEchecSuppression(error) },
      });
      return reponseErreur(
        `${messageEchecSuppression(error)} État partiel possible : vérifiez GitHub et Vercel avant de réessayer.`,
        503,
        etapes,
      );
    }

    await journaliserAction(admin, authorization.email, {
      action: supprimerDonnees ? "site_supprime" : "site_ressources_traitees",
      cible: "sites",
      cible_id: cible.id,
      avant: {
        nom: cible.name,
        tenant_id: cible.tenant_id,
        github_repository: cible.github_repository,
        vercel_project_id: cible.vercel_project_id,
      },
      apres: supprimerDonnees ? null : {
        github_repository: depotPartage || depotArchive || !depotTraite ? cible.github_repository : null,
        vercel_project_id: projetPartage || !projetTraite ? cible.vercel_project_id : null,
        archived_at: cible.archived_at,
      },
      detail: {
        depot_github_action: actionDepotGithub,
        depot_github_supprime: depotSupprime && !depotPartage,
        depot_github_deja_absent: depotTraite && !depotExiste && !depotPartage,
        depot_github_archive: depotArchive,
        projet_vercel_supprime: projetSupprime && !projetPartage,
        projet_vercel_deja_absent: projetTraite && !projetExiste && !projetPartage,
        projet_vercel_conserve: conserverProjetVercel && Boolean(cible.vercel_project_id),
        depot_github_partage_conserve: depotPartage,
        projet_vercel_partage_conserve: projetPartage,
        deploiements_vercel_supprimes: deploiementsTraites,
        donnees_plateforme_supprimees: supprimerDonnees,
        progression: etapes,
        donnees_authentification_partagees_conservees: true,
      },
    });

    return NextResponse.json({
      ok: true,
      sauvegarde_id: sauvegardeIdSite,
      site_supprime: supprimerDonnees,
      donnees_plateforme_conservees: !supprimerDonnees,
      depot_github_action: depotPartage ? "conserve_partage" : actionDepotGithub,
      depot_github_archive: depotArchive,
      projet_vercel_conserve: conserverProjetVercel || projetPartage,
      deploiements_vercel_supprimes: deploiementsTraites,
      projet_vercel_supprime: projetSupprime,
      depot_github_supprime: depotSupprime,
      ressources_partagees: { github: depotPartage, vercel: projetPartage },
      etapes,
    }, { headers: { "cache-control": "no-store, private" } });
  }

  if (cible.archived_at === null) {
    return reponseErreur("Archivez d’abord ce site avant de supprimer l’espace client.", 409);
  }
  if (typeof espace.slug !== "string" || corps.data.confirmation !== espace.slug) {
    return reponseErreur("L’identifiant de l’espace ne correspond pas.", 400);
  }

  const { data: ressourcesBrutes, error: erreurRessources, count } = await admin
    .from("sites")
    .select("id,name,tenant_id,archived_at,github_repository,vercel_project_id,protected", { count: "exact" })
    .eq("tenant_id", cible.tenant_id)
    .order("id", { ascending: true })
    .limit(MAX_SITES_CLIENT);
  if (erreurRessources || !ressourcesBrutes || !count) {
    console.error("[mgs-admin-suppression] Lecture des sites du client impossible.", erreurRessources?.code);
    return reponseErreur("Les sites associés à l’espace client n’ont pas pu être vérifiés.", 503);
  }
  if (count > MAX_SITES_CLIENT) {
    return reponseErreur("Cet espace dépasse la limite de sites traitable en une seule suppression.", 409);
  }

  const sites = ressourcesBrutes as RessourceSite[];
  if (sites.some((site) => site.archived_at === null)) {
    return reponseErreur(
      "Archivez tous les sites de cet espace avant sa suppression définitive.",
      409,
    );
  }

  // Protection des projets critiques, puis sauvegarde prealable complete de
  // l'espace et de tous ses sites. Aucune des deux etapes ne reussit = rien
  // n'est supprime.
  let motifProtectionEspace: string | null = null;
  try {
    motifProtectionEspace = await verifierProtectionAvantSuppression(
      admin,
      sites.map((site) => ({
        id: site.id,
        name: site.name,
        vercel_project_id: site.vercel_project_id,
        protected: site.protected ?? null,
      })),
    );
  } catch (error) {
    console.error("[mgs-admin-suppression] Vérification de protection impossible.", error);
    return reponseErreur("La vérification de la protection des projets est impossible ; rien n’a été modifié.", 503);
  }
  if (motifProtectionEspace) return reponseErreur(motifProtectionEspace, 409);
  const sauvegardeIdEspace = await creerSauvegardeAvantSuppression(
    admin,
    sites.map((site) => ({
      id: site.id,
      name: site.name,
      tenant_id: cible.tenant_id as string,
      github_repository: site.github_repository,
      vercel_project_id: site.vercel_project_id,
      protected: site.protected ?? null,
    })),
    cible.tenant_id,
    authorization.email,
  );
  if (!sauvegardeIdEspace) {
    return reponseErreur("La sauvegarde préalable a échoué ; rien n’a été supprimé.", 503);
  }
  await journaliserAction(admin, authorization.email, {
    action: "site_suppression_sauvegarde",
    cible: "tenants",
    cible_id: cible.tenant_id,
    detail: { backup_id: sauvegardeIdEspace, tenant_id: cible.tenant_id, sites: sites.length },
  });

  const depotsUniques = new Map<string, {
    site_id: string;
    depot: { owner: string; repo: string };
  }>();
  try {
    for (const site of sites) {
      if (!site.github_repository) continue;
      const depot = depotGitHub(site.github_repository);
      depotsUniques.set(`${depot.owner}/${depot.repo}`.toLowerCase(), {
        site_id: site.id,
        depot,
      });
    }
  } catch (error) {
    return reponseErreur(
      error instanceof Error ? error.message : "Un dépôt GitHub est invalide.",
      409,
    );
  }
  const depots: {
    site_id: string;
    depot: { owner: string; repo: string };
    identifiants: IdentifiantsFournisseur;
  }[] = [];
  try {
    for (const entree of depotsUniques.values()) {
      const identifiants = await lireIdentifiantsFournisseurSite(entree.site_id, "github");
      if (!identifiants) {
        return reponseErreur("La connexion GitHub du site n’est pas configurée.", 503);
      }
      depots.push({ ...entree, identifiants });
    }
  } catch (error) {
    console.error("[mgs-admin-suppression] Lecture des connexions GitHub impossible.", error);
    return reponseErreur("Les connexions GitHub des sites ne peuvent pas être vérifiées.", 503);
  }
  const projets = new Map<string, {
    project_id: string;
    site_id: string;
    identifiants: IdentifiantsFournisseur;
  }>();
  try {
    for (const site of sites) {
      if (!site.vercel_project_id || projets.has(site.vercel_project_id)) continue;
      const identifiants = await lireIdentifiantsFournisseurSite(site.id, "vercel");
      if (!identifiants) {
        return reponseErreur("La connexion Vercel du site n’est pas configurée.", 503);
      }
      projets.set(site.vercel_project_id, {
        project_id: site.vercel_project_id,
        site_id: site.id,
        identifiants,
      });
    }
  } catch (error) {
    console.error("[mgs-admin-suppression] Lecture des connexions fournisseur impossible.", error);
    return reponseErreur("Les connexions GitHub ou Vercel des sites ne peuvent pas être vérifiées.", 503);
  }
  const listeProjets = [...projets.values()];
  const depotsNomsUniques = [...new Set(depots.map(({ depot }) => `${depot.owner}/${depot.repo}`))];
  for (const depot of depotsNomsUniques) {
    try {
      if (await depotGitHubUtiliseAilleurs(admin, depot, { tenantId: cible.tenant_id })) {
        return reponseErreur("Un dépôt GitHub est également rattaché à un autre espace client.", 409);
      }
    } catch (error) {
      console.error("[mgs-admin-suppression] Vérification de propriété GitHub impossible.", error);
      return reponseErreur("Les dépôts GitHub ne peuvent pas être vérifiés.", 503);
    }
  }

  const projetsUniques = [...projets.keys()];
  if (projetsUniques.length > 0) {
    const { data: projetPartage, error: erreurProjetPartage } = await admin
      .from("sites")
      .select("id")
      .neq("tenant_id", cible.tenant_id)
      .in("vercel_project_id", projetsUniques)
      .limit(1);
    if (erreurProjetPartage) {
      console.error("[mgs-admin-suppression] Vérification de propriété Vercel impossible.", erreurProjetPartage.code);
      return reponseErreur("Les projets Vercel ne peuvent pas être vérifiés.", 503);
    }
    if (projetPartage?.length) {
      return reponseErreur("Un projet Vercel est également rattaché à un autre espace client.", 409);
    }
  }

  const depotsExistants: typeof depots = [];
  const projetsExistants: typeof listeProjets = [];
  const deploiementsExistants: {
    project_id: string;
    deployment_id: string;
    identifiants: IdentifiantsFournisseur;
  }[] = [];
  try {
    for (const entree of depots) {
      if (await lireDepotGitHub(entree.depot, entree.identifiants.token)) {
        depotsExistants.push(entree);
      }
    }
    for (const entree of listeProjets) {
      if (await lireProjetVercel(
        entree.project_id,
        entree.identifiants.token,
        entree.identifiants.teamId,
      )) {
        projetsExistants.push(entree);
        const deploiements = await lireDeploiementsVercel(
          entree.project_id,
          entree.identifiants.token,
          entree.identifiants.teamId,
        );
        deploiementsExistants.push(...deploiements.map((deployment_id) => ({
          project_id: entree.project_id,
          deployment_id,
          identifiants: entree.identifiants,
        })));
      }
    }
  } catch (error) {
    console.error("[mgs-admin-suppression] Vérification externe impossible.", error);
    return reponseErreur(
      error instanceof ErreurSuppressionRessource
        ? messageEchecSuppression(error)
        : error instanceof Error
          ? error.message
          : "Les ressources externes n’ont pas pu être vérifiées.",
      503,
    );
  }

  let nombreDepotsTraites = 0;
  try {
    for (const entree of depotsExistants) {
      await supprimerDepotGitHub(entree.depot, entree.identifiants.token);
      nombreDepotsTraites += 1;
    }
    for (const entree of deploiementsExistants) {
      await supprimerDeploiementVercel(
        entree.deployment_id,
        entree.identifiants.token,
        entree.identifiants.teamId,
      );
    }
    for (const entree of projetsExistants) {
      await supprimerProjetVercel(
        entree.project_id,
        entree.identifiants.token,
        entree.identifiants.teamId,
      );
    }
  } catch (error) {
    console.error("[mgs-admin-suppression] Suppression externe incomplète.", error);
    const avancement = nombreDepotsTraites
      ? ` ${nombreDepotsTraites} dépôt(s) GitHub sont déjà supprimés ou absents.`
      : "";
    return reponseErreur(
      `${messageEchecSuppression(error)}${avancement} État partiel possible : les sites restent archivés, mais des ressources externes peuvent déjà avoir été supprimées. Vérifiez GitHub et Vercel avant de réessayer.`,
      503,
    );
  }

  const { error: erreurSuppression } = await admin.rpc("supprimer_espace_client_definitivement", {
    p_tenant_id: cible.tenant_id,
    p_site_ids: sites.map((site) => site.id),
  });
  if (erreurSuppression) {
    console.error("[mgs-admin-suppression] Suppression transactionnelle impossible.", erreurSuppression.code);
    return reponseErreur(
      "GitHub et Vercel ont été traités, mais la suppression des données n’a pas été confirmée. Relancez l’action pour terminer.",
      503,
    );
  }

  await journaliserAction(admin, authorization.email, {
    action: "espace_client_supprime",
    cible: "tenants",
    cible_id: cible.tenant_id,
    avant: {
      nom: espace.name,
      slug: espace.slug,
      sites: sites.map((site) => site.name),
    },
    apres: null,
    detail: {
      depots_github_supprimes: depotsExistants.map(({ depot }) => `${depot.owner}/${depot.repo}`),
      projets_vercel_supprimes: projetsExistants.map(({ project_id }) => project_id),
      deploiements_vercel_supprimes: deploiementsExistants.length,
      identites_auth_conservees: true,
    },
  });

  return NextResponse.json({
    ok: true,
    sauvegarde_id: sauvegardeIdEspace,
    sites_supprimes: sites.length,
    depots_github_supprimes: depotsExistants.length,
    projets_vercel_supprimes: projetsExistants.length,
    deploiements_vercel_supprimes: deploiementsExistants.length,
  }, {
    headers: { "cache-control": "no-store, private" },
  });
}
