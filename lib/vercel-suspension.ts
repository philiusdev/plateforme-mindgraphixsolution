/**
 * Inventaire et operations Vercel pour le cycle de vie d'un site.
 *
 * Les chemins sont CONFIRMES dans la specification officielle (openapi.vercel.sh) :
 *   - GET  /v9/projects/{idOrName}/domains   (getProjectDomains, teamId en query)
 *   - GET  /v7/deployments                   (getDeployments, projectId/target/limit)
 *   - GET  /v13/deployments/{idOrUrl}        (getDeployment, sonde d'etat)
 *   - POST /v13/deployments                  (createDeployment, {deploymentId, target})
 *     deploymentId = identifiant d'un deploiement existant a repliquer (redeploy).
 *   - POST /v10/projects/{idOrName}/env?upsert=true  (createProjectEnv, objet unique)
 *   - DELETE /v13/deployments/{id}           (deleteDeployment)
 * Ne rien inventer au-dela de ces contrats.
 */
import { lookup as dnsLookup } from "node:dns/promises";
import { isIP } from "node:net";

const VERCEL_API = "https://api.vercel.com";
/**
 * Delai d'attente des appels a l'API Vercel (8 s en production).
 *
 * Surchargeable par MGS_VERCEL_DELAI_MS pour les tests : le test de panne de
 * l'agent e2e a besoin d'une expiration rapide et deterministe, independante
 * du noeud d'execution. Jamais definie en production : la valeur par defaut
 * est celle de la specification, et une valeur invalide est ignoree.
 */
const DELAI_MS = Number(process.env.MGS_VERCEL_DELAI_MS ?? 8_000) || 8_000;
const DEPLOIEMENTS_INVENTAIRE_MAX = 8;
const ATTENTE_ETAT_MS = 5_000;
const ATTENTE_DEADLINE_MS = 5 * 60_000;

export type AccesVercel = { token: string; teamId: string | undefined };

export type DomaineVercel = { name: string; verified: boolean | null };
export type DeploiementVercel = {
  uid: string;
  url: string;
  readyState: string | null;
  target: string | null;
  createdAt: number | null;
};
export type UrlInventaire = { url: string; source: "site" | "domaine" | "deploiement"; hote: string };

async function requeteVercel(
  chemin: string,
  acces: AccesVercel,
  init: { method?: string; body?: unknown } = {},
): Promise<{ status: number; payload: unknown }> {
  const url = new URL(`${VERCEL_API}${chemin}`);
  if (acces.teamId) url.searchParams.set("teamId", acces.teamId);
  const response = await fetch(url, {
    method: init.method ?? "GET",
    headers: {
      Authorization: `Bearer ${acces.token}`,
      "Content-Type": "application/json",
    },
    body: init.body === undefined ? undefined : JSON.stringify(init.body),
    cache: "no-store",
    signal: AbortSignal.timeout(DELAI_MS),
  });
  const payload = await response.json().catch(() => null);
  await response.body?.cancel().catch(() => undefined);
  return { status: response.status, payload };
}

export async function listerDomainesProjet(
  projectId: string,
  acces: AccesVercel,
): Promise<DomaineVercel[]> {
  const { status, payload } = await requeteVercel(
    `/v9/projects/${encodeURIComponent(projectId)}/domains`,
    acces,
  );
  if (status !== 200 || !payload || typeof payload !== "object") {
    throw new Error(`Vercel n'a pas rendu la liste des domaines du projet (HTTP ${status}).`);
  }
  const bruts = (payload as { domains?: unknown[] }).domains;
  if (!Array.isArray(bruts)) return [];
  return bruts
    .map((domaine) => {
      const nom = typeof (domaine as { name?: unknown })?.name === "string" ? String((domaine as { name?: unknown }).name) : null;
      const verifie = typeof (domaine as { verified?: unknown })?.verified === "boolean"
        ? Boolean((domaine as { verified?: unknown }).verified)
        : null;
      return nom ? { name: nom, verified: verifie } : null;
    })
    .filter((domaine): domaine is DomaineVercel => domaine !== null);
}

export async function listerDeploiementsProjet(
  projectId: string,
  acces: AccesVercel,
  limite = 20,
): Promise<DeploiementVercel[]> {
  // `state` de getDeployments accepte readyState (READY, ERROR, BUILDING...).
  const requete = new URLSearchParams({ projectId, limit: String(limite) });
  const { status, payload } = await requeteVercel(`/v7/deployments?${requete}`, acces);
  if (status !== 200 || !payload || typeof payload !== "object") {
    throw new Error(`Vercel n'a pas rendu la liste des deploiements du projet (HTTP ${status}).`);
  }
  const bruts = (payload as { deployments?: unknown[] }).deployments;
  if (!Array.isArray(bruts)) return [];
  return bruts
    .map((entree) => {
      const e = entree as {
        uid?: unknown; url?: unknown; readyState?: unknown; target?: unknown; createdAt?: unknown;
      };
      if (typeof e.uid !== "string" || typeof e.url !== "string") return null;
      return {
        uid: e.uid,
        url: e.url,
        readyState: typeof e.readyState === "string" ? e.readyState : null,
        target: typeof e.target === "string" ? e.target : null,
        createdAt: typeof e.createdAt === "number" ? e.createdAt : null,
      };
    })
    .filter((entree): entree is DeploiementVercel => entree !== null);
}

function hotePublic(value: string): string | null {
  try {
    const url = new URL(value);
    if (url.protocol !== "https:" && url.protocol !== "http:") return null;
    return url.hostname;
  } catch {
    return null;
  }
}

/**
 * URL publiques a verifier pour un site : l'URL enregistree en base, les
 * domaines du projet Vercel, l'alias de production `<projet>.vercel.app`, et
 * les URL des deploiements recents (production et previews). Dedoublonnees
 * par hote, en https.
 */
export async function inventaireUrlsPubliques(
  site: { url?: string | null },
  projectId: string,
  nomProjet: string | null,
  acces: AccesVercel,
): Promise<UrlInventaire[]> {
  const parHote = new Map<string, UrlInventaire>();
  const ajouter = (value: string, source: UrlInventaire["source"]) => {
    const hote = hotePublic(value);
    if (!hote || parHote.has(hote)) return;
    parHote.set(hote, { url: `https://${hote}/`, source, hote });
  };
  if (site.url) ajouter(site.url, "site");
  const [domaines, deploiements] = await Promise.all([
    listerDomainesProjet(projectId, acces).catch(() => [] as DomaineVercel[]),
    listerDeploiementsProjet(projectId, acces, 20).catch(() => [] as DeploiementVercel[]),
  ]);
  for (const domaine of domaines) ajouter(`https://${domaine.name}/`, "domaine");
  if (nomProjet) {
    // L'alias par defaut du projet, si l'API des domaines ne le rend pas.
    ajouter(`https://${nomProjet}.vercel.app/`, "domaine");
  }
  const parDate = [...deploiements].sort((a, b) => (b.createdAt ?? 0) - (a.createdAt ?? 0));
  for (const deploiement of parDate.slice(0, DEPLOIEMENTS_INVENTAIRE_MAX)) {
    // L'URL de deploiement sert l'ancien code meme apres une suspension du
    // domaine : la bloquer est le seul moyen de fermer la session client.
    ajouter(`https://${deploiement.url}/`, "deploiement");
  }
  return [...parHote.values()];
}

/** Eleve/supprime SITE_SUSPENDED pour production, preview et development. */
export async function poserSiteSuspended(
  projectId: string,
  acces: AccesVercel,
  value: "true" | "false",
): Promise<void> {
  // upsert=true + cle identique : la variable est creee si absente,
  // remplacee sinon. `plain` suffit : la valeur n'est pas un secret.
  const { status } = await requeteVercel(
    `/v10/projects/${encodeURIComponent(projectId)}/env?upsert=true`,
    acces,
    {
      method: "POST",
      body: { key: "SITE_SUSPENDED", value, type: "plain", target: ["production", "preview", "development"] },
    },
  );
  if (status !== 200 && status !== 201) {
    throw new Error(`Vercel a refuse la variable SITE_SUSPENDED (HTTP ${status}).`);
  }
}

/** Supprime SITE_SUSPENDED (le middleware du site n'intervient plus). */
export async function supprimerSiteSuspended(
  projectId: string,
  acces: AccesVercel,
): Promise<boolean> {
  const { status, payload } = await requeteVercel(
    `/v10/projects/${encodeURIComponent(projectId)}/env`,
    acces,
  );
  if (status !== 200 || !payload || typeof payload !== "object") return false;
  const variables = (payload as { envs?: { id?: string; key?: string }[] }).envs;
  if (!Array.isArray(variables)) return false;
  const cible = variables.find((variable) => variable?.key === "SITE_SUSPENDED");
  if (!cible?.id) return false;
  const suppression = await requeteVercel(
    `/v10/projects/${encodeURIComponent(projectId)}/env/${encodeURIComponent(cible.id)}`,
    acces,
    { method: "DELETE" },
  );
  return suppression.status === 200 || suppression.status === 204;
}

/** Relit SITE_SUSPENDED ; null si la variable n'existe pas. */
export async function lireSiteSuspended(
  projectId: string,
  acces: AccesVercel,
): Promise<string | null> {
  const { status, payload } = await requeteVercel(
    `/v10/projects/${encodeURIComponent(projectId)}/env`,
    acces,
  );
  if (status !== 200 || !payload || typeof payload !== "object") return null;
  const variables = (payload as { envs?: { key?: string; value?: string }[] }).envs;
  if (!Array.isArray(variables)) return null;
  const cible = variables.find((variable) => variable?.key === "SITE_SUSPENDED");
  return typeof cible?.value === "string" ? cible.value : null;
}

/** Redemarre la production a partir du dernier deploiement READY. */
export async function redemarrerDepuisDernierReady(
  projectId: string,
  acces: AccesVercel,
): Promise<{ deploymentId: string }> {
  const deploiements = await listerDeploiementsProjet(projectId, acces, 20);
  const ready = [...deploiements]
    .filter((deploiement) => deploiement.readyState === "READY" && deploiement.target === "production")
    .sort((a, b) => (b.createdAt ?? 0) - (a.createdAt ?? 0))[0];
  if (!ready) {
    throw new Error("Aucun deploiement de production READY n'a ete trouve pour redeployer.");
  }
  const { status, payload } = await requeteVercel(
    "/v13/deployments",
    acces,
    { method: "POST", body: { deploymentId: ready.uid, target: "production" } },
  );
  if (status !== 200 && status !== 201) {
    throw new Error(`Vercel a refuse le redemarrage du deploiement (HTTP ${status}).`);
  }
  const uid = (payload as { uid?: unknown; id?: unknown })?.uid ?? (payload as { id?: unknown })?.id;
  if (typeof uid !== "string") {
    throw new Error("Vercel n'a pas rendu l'identifiant du nouveau deploiement.");
  }
  return { deploymentId: uid };
}

/** Interroge l'etat du deploiement jusqu'a READY, ERROR, CANCELED ou TIMEOUT. */
export async function attendreDeploiementReady(
  deploymentId: string,
  acces: AccesVercel,
): Promise<{ etat: "READY" | "ERROR" | "CANCELED" | "TIMEOUT"; detail?: string | null }> {
  const deadline = Date.now() + ATTENTE_DEADLINE_MS;
  while (Date.now() < deadline) {
    const { status, payload } = await requeteVercel(
      `/v13/deployments/${encodeURIComponent(deploymentId)}`,
      acces,
    );
    if (status !== 200) return { etat: "ERROR", detail: `HTTP ${status} pendant le suivi.` };
    const etat = (payload as { readyState?: unknown; state?: unknown })?.readyState
      ?? (payload as { state?: unknown })?.state;
    if (typeof etat === "string") {
      if (etat === "READY") return { etat: "READY" };
      if (etat === "ERROR" || etat === "CANCELED") return { etat, detail: (payload as { errorMessage?: string })?.errorMessage ?? null };
    }
    await new Promise((resolve) => setTimeout(resolve, ATTENTE_ETAT_MS));
  }
  return { etat: "TIMEOUT" };
}

/** Verifie qu'un hote repond bien avant de faire confiance a l'inventaire. */
export async function resolvablePubliquement(hostname: string): Promise<boolean> {
  if (isIP(hostname) !== 0) return false;
  try {
    const entrees = await dnsLookup(hostname, { all: true, family: 4, verbatim: true });
    return entrees.length > 0;
  } catch {
    return false;
  }
}
