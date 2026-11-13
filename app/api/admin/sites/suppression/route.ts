import { NextResponse } from "next/server";
import { z } from "zod";

import { journaliserAction } from "@/lib/admin-journal";
import { exigerReauthentification } from "@/lib/admin-step-up-http";
import { jetonsSite } from "@/lib/comptes-fournisseurs";
import { requirePlatformPermission } from "@/lib/platform-admin-auth";
import { getAdminClient } from "@/lib/supabase-admin";

const schema = z.object({
  site_id: z.string().uuid(),
  confirmation: z.string().trim().min(2).max(120),
  portee: z.enum(["site", "client"]).default("client"),
  options: z.object({
    supprimer_projet_vercel: z.boolean().default(true),
    depot_github: z.enum(["supprimer", "archiver", "conserver"]).default("supprimer"),
    supprimer_donnees_base: z.boolean().default(true),
  }).default({
    supprimer_projet_vercel: true,
    depot_github: "supprimer",
    supprimer_donnees_base: true,
  }),
});

const API_GITHUB = "https://api.github.com";
const API_VERCEL = "https://api.vercel.com";
const DELAI_REQUETE_MS = 8_000;
const MAX_SITES_CLIENT = 100;
const TAILLE_PAGE_DEPLOIEMENTS = 100;
const MAX_DEPLOIEMENTS_PROJET = 5_000;

type RessourceSite = {
  id: string;
  name: string;
  archived_at: string | null;
  github_repository: string | null;
  vercel_project_id: string | null;
};

type IdentifiantsFournisseur = { token: string; teamId: string | null };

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
      ? `GitHub refuse la suppression${error.ressource ? ` du dépôt « ${error.ressource} »` : ""}. Le compte connecté doit avoir un accès administrateur au dépôt et le jeton doit autoriser « Administration : écriture ». Corrigez la connexion GitHub puis relancez l’action.`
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
  await response.body?.cancel();
  if (!response.ok && response.status !== 404 && response.status !== 410) {
    throw new ErreurSuppressionRessource(
      "GitHub",
      "dépôt",
      response.status,
      `${depot.owner}/${depot.repo}`,
    );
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

function reponseErreur(message: string, status: number) {
  return NextResponse.json({ error: message }, {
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

  const admin = getAdminClient();
  const { data: cible, error: erreurCible } = await admin
    .from("sites")
    .select("id,tenant_id,name,archived_at,github_repository,vercel_project_id,tenant:tenants!inner(id,name,slug)")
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
    const options = corps.data.options;
    const etapes: { etape: string; statut: "fait" | "ignore" | "echec"; detail?: string }[] = [];

    if (cible.archived_at === null) {
      return reponseErreur("Archivez d’abord ce site avant de le supprimer définitivement. Vous pouvez aussi le suspendre temporairement.", 409);
    }
    if (typeof cible.name !== "string" || corps.data.confirmation !== cible.name) {
      return reponseErreur("Le nom du site ne correspond pas.", 400);
    }

    const usagesDepot = cible.github_repository
      ? await admin
          .from("sites")
          .select("id")
          .neq("id", cible.id)
          .eq("github_repository", cible.github_repository)
          .limit(1)
      : { data: [], error: null };
    const usagesVercel = cible.vercel_project_id
      ? await admin
          .from("sites")
          .select("id")
          .neq("id", cible.id)
          .eq("vercel_project_id", cible.vercel_project_id)
          .limit(1)
      : { data: [], error: null };
    if (usagesDepot.error || usagesVercel.error) {
      console.error("[mgs-admin-suppression] Vérification des ressources du site impossible.", {
        github: usagesDepot.error?.code,
        vercel: usagesVercel.error?.code,
      });
      return reponseErreur("Les ressources du site ne peuvent pas être vérifiées.", 503);
    }

    const depotPartage = Boolean(usagesDepot.data?.length);
    const projetPartage = Boolean(usagesVercel.data?.length);
    let depot: { owner: string; repo: string } | null = null;
    if (cible.github_repository && !depotPartage) {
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
      if (depot && options.depot_github !== "conserver") {
        identifiantsGitHub = await lireIdentifiantsFournisseurSite(cible.id, "github");
      }
      if (cible.vercel_project_id && !projetPartage && options.supprimer_projet_vercel) {
        identifiantsVercel = await lireIdentifiantsFournisseurSite(cible.id, "vercel");
      }
    } catch (error) {
      console.error("[mgs-admin-suppression] Lecture des connexions fournisseur impossible.", error);
      return reponseErreur("Les connexions GitHub ou Vercel du site ne peuvent pas être vérifiées.", 503);
    }

    if (
      (depot && options.depot_github !== "conserver" && !identifiantsGitHub) ||
      (cible.vercel_project_id && !projetPartage && options.supprimer_projet_vercel && !identifiantsVercel)
    ) {
      return reponseErreur("Les accès GitHub ou Vercel nécessaires aux options choisies ne sont pas configurés.", 503);
    }

    let depotExiste = false;
    let projetExiste = false;
    let depotTraite = false;
    let deploiements: string[] = [];
    try {
      // 1) Vérifications externes
      etapes.push({ etape: "verification_ressources_externes", statut: "fait" });
      if (depot && identifiantsGitHub) {
        depotExiste = await lireDepotGitHub(depot, identifiantsGitHub.token);
      }
      if (cible.vercel_project_id && !projetPartage && options.supprimer_projet_vercel && identifiantsVercel) {
        projetExiste = await lireProjetVercel(cible.vercel_project_id, identifiantsVercel.token, identifiantsVercel.teamId);
        if (projetExiste) {
          deploiements = await lireDeploiementsVercel(cible.vercel_project_id, identifiantsVercel.token, identifiantsVercel.teamId);
        }
      }

      // 2) Dépôt GitHub (supprimer ou archiver)
      if (!depot || depotPartage) {
        etapes.push({ etape: "depot_github", statut: "ignore", detail: depotPartage ? "Dépôt partagé conservé." : "Aucun dépôt associé." });
      } else if (options.depot_github === "conserver") {
        etapes.push({ etape: "depot_github", statut: "ignore", detail: "Option : conserver le dépôt." });
      } else if (!depotExiste) {
        etapes.push({ etape: "depot_github", statut: "fait", detail: "Dépôt déjà absent." });
      } else if (options.depot_github === "archiver") {
        await archiverDepotGitHub(depot, identifiantsGitHub!.token);
        depotTraite = true;
        etapes.push({ etape: "depot_github", statut: "fait", detail: "Dépôt archivé." });
      } else {
        await supprimerDepotGitHub(depot, identifiantsGitHub!.token);
        depotTraite = true;
        etapes.push({ etape: "depot_github", statut: "fait", detail: "Dépôt supprimé." });
      }

      // 3) Déploiements Vercel
      if (!options.supprimer_projet_vercel || projetPartage || !cible.vercel_project_id) {
        etapes.push({ etape: "deploiements_vercel", statut: "ignore", detail: projetPartage ? "Projet partagé conservé." : "Option/projet non applicable." });
      } else if (!projetExiste) {
        etapes.push({ etape: "deploiements_vercel", statut: "fait", detail: "Projet déjà absent." });
      } else {
        for (const deploiementId of deploiements) {
          await supprimerDeploiementVercel(deploiementId, identifiantsVercel!.token, identifiantsVercel!.teamId);
        }
        etapes.push({ etape: "deploiements_vercel", statut: "fait", detail: `${deploiements.length} déploiement(s) traité(s).` });
      }

      // 4) Projet Vercel
      if (!options.supprimer_projet_vercel || projetPartage || !cible.vercel_project_id) {
        etapes.push({ etape: "projet_vercel", statut: "ignore", detail: projetPartage ? "Projet partagé conservé." : "Option/projet non applicable." });
      } else if (!projetExiste) {
        etapes.push({ etape: "projet_vercel", statut: "fait", detail: "Projet déjà absent." });
      } else {
        await supprimerProjetVercel(cible.vercel_project_id, identifiantsVercel!.token, identifiantsVercel!.teamId);
        etapes.push({ etape: "projet_vercel", statut: "fait", detail: "Projet supprimé (domaines et variables inclus)." });
      }
    } catch (error) {
      console.error("[mgs-admin-suppression] Suppression du site incomplète.", error);
      etapes.push({ etape: "erreur", statut: "echec", detail: messageEchecSuppression(error) });
      const avancement = depotTraite ? " Le dépôt GitHub a déjà été traité." : "";
      return NextResponse.json({
        error: `${messageEchecSuppression(error)}${avancement} Le site reste archivé.`,
        etapes,
      }, { status: 503, headers: { "cache-control": "no-store, private" } });
    }

    // 5) Données en base
    if (options.supprimer_donnees_base) {
      const { error: erreurSuppressionSite } = await admin.rpc(
        "supprimer_site_archive_definitivement",
        { p_site_id: cible.id },
      );
      if (erreurSuppressionSite) {
        console.error("[mgs-admin-suppression] Suppression transactionnelle du site impossible.", erreurSuppressionSite.code);
        etapes.push({ etape: "donnees_base", statut: "echec", detail: "Suppression en base non confirmée." });
        return NextResponse.json({
          error: "Les ressources externes ont été traitées, mais la suppression du site en base n’a pas été confirmée. Réessayez.",
          etapes,
        }, { status: 503, headers: { "cache-control": "no-store, private" } });
      }
      etapes.push({ etape: "donnees_base", statut: "fait", detail: "Données de plateforme du site supprimées." });
    } else {
      etapes.push({ etape: "donnees_base", statut: "ignore", detail: "Option : conserver les données en base (site archivé)." });
    }

    await journaliserAction(admin, authorization.email, {
      action: options.supprimer_donnees_base ? "site_supprime" : "site_ressources_nettoyees",
      cible: "sites",
      cible_id: cible.id,
      avant: {
        nom: cible.name,
        tenant_id: cible.tenant_id,
        github_repository: cible.github_repository,
        vercel_project_id: cible.vercel_project_id,
      },
      apres: options.supprimer_donnees_base ? null : { archived_at: cible.archived_at },
      detail: {
        options,
        etapes,
        depot_github_partage_conserve: depotPartage,
        projet_vercel_partage_conserve: projetPartage,
        deploiements_vercel_supprimes: deploiements.length,
      },
    });

    return NextResponse.json({
      ok: true,
      site_supprime: options.supprimer_donnees_base,
      deploiements_vercel_supprimes: deploiements.length,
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
    .select("id,name,archived_at,github_repository,vercel_project_id", { count: "exact" })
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
  if (depotsNomsUniques.length > 0) {
    const { data: depotPartage, error: erreurDepotPartage } = await admin
      .from("sites")
      .select("id")
      .neq("tenant_id", cible.tenant_id)
      .in("github_repository", depotsNomsUniques)
      .limit(1);
    if (erreurDepotPartage) {
      console.error("[mgs-admin-suppression] Vérification de propriété GitHub impossible.", erreurDepotPartage.code);
      return reponseErreur("Les dépôts GitHub ne peuvent pas être vérifiés.", 503);
    }
    if (depotPartage?.length) {
      return reponseErreur("Un dépôt GitHub est également rattaché à un autre espace client.", 409);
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
      error instanceof Error ? error.message : "Les ressources externes n’ont pas pu être vérifiées.",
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
      `${messageEchecSuppression(error)}${avancement} Les sites restent archivés.`,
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
    sites_supprimes: sites.length,
    depots_github_supprimes: depotsExistants.length,
    projets_vercel_supprimes: projetsExistants.length,
    deploiements_vercel_supprimes: deploiementsExistants.length,
  }, {
    headers: { "cache-control": "no-store, private" },
  });
}
