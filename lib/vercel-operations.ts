import type { AccesVercel } from "@/lib/vercel-protection";

/**
 * Client serveur pour les opérations d'exploitation des projets Vercel.
 *
 * ---------------------------------------------------------------------------
 * CE MODULE FAIT, ET POURQUOI
 * ---------------------------------------------------------------------------
 * La console sait lire un projet (état, protection) mais pas le piloter :
 * redéployer, gérer les variables d'environnement, attacher un domaine. Ces
 * gestes existaient uniquement dans le tableau de bord Vercel ; la plateforme
 * dépendait donc encore de Vercel pour un tiers de sa boucle d'exploitation.
 *
 * Les règles non négociables de ce module :
 *   1. Les VALEURS des variables d'environnement ne sortent jamais. Les
 *      fonctions qui listent les variables suppriment `value` avant tout
 *      retour, et aucune réponse n'inclut la valeur en clair. Une valeur
 *      sensible reste entre la tête de la personne qui l'écrit et Vercel.
 *   2. Toute écriture exige un `AccesVercel` résolu pour CE site (compte
 *      personnel du client ou jeton plateforme), jamais un jeton global
 *      « parce que c'est plus simple ».
 *   3. Les réponses externes ne sont pas relayées telles quelles : chaque
 *      fonction modelise ce dont la console a besoin, et rien d'autre.
 *   4. Les erreurs Vercel deviennent une `ErreurVercel` francisée, avec le
 *      statut HTTP d'origine quand il est exploitable par la route.
 */

const VERCEL_API = "https://api.vercel.com";
const DELAI_VERCEL_MS = 8_000;

export class ErreurVercel extends Error {
  readonly statut: number;

  constructor(statut: number, message: string) {
    super(message);
    this.name = "ErreurVercel";
    this.statut = statut;
  }
}

function urlProjet(chemins: string, projectId: string, teamId: string | undefined): URL {
  /** Les endpoints /v9 utilisent {idOrName} ; un identifiant de projet est un id. */
  const url = new URL(`${VERCEL_API}${chemins.replace("{projectId}", encodeURIComponent(projectId))}`);
  if (teamId) url.searchParams.set("teamId", teamId);
  return url;
}

function urlAvecElement(chemins: string, projectId: string, element: string, teamId: string | undefined): URL {
  return urlProjet(
    chemins
      .replace("{varId}", encodeURIComponent(element))
      .replace("{domaine}", encodeURIComponent(element))
      .replace("{deploiement}", encodeURIComponent(element)),
    projectId,
    teamId,
  );
}

async function appelerVercel<T>(
  url: URL,
  jetons: AccesVercel,
  init: { method?: string; coros?: unknown } = {},
): Promise<T> {
  const reponse = await fetch(url, {
    method: init.method ?? "GET",
    headers: {
      Authorization: `Bearer ${jetons.token}`,
      ...(init.coros !== undefined ? { "Content-Type": "application/json" } : {}),
    },
    ...(init.coros !== undefined ? { body: JSON.stringify(init.coros) } : {}),
    cache: "no-store",
    signal: AbortSignal.timeout(DELAI_VERCEL_MS),
  }).catch((erreur: unknown) => {
    const message = erreur instanceof Error ? erreur.message : "Erreur réseau.";
    throw new ErreurVercel(503, `Vercel n’a pas répondu (${message}).`);
  });

  let corps: unknown = null;
  try {
    corps = await reponse.json();
  } catch {
    corps = null;
  }

  if (!reponse.ok) {
    const detail = (corps as { error?: { message?: unknown }; message?: unknown } | null) ?? null;
    const brut = typeof detail?.error?.message === "string" ? detail.error.message
      : typeof detail?.message === "string" ? detail.message
        : null;
    throw new ErreurVercel(
      reponse.status,
      brut ? `Vercel refuse : ${brut.slice(0, 300)}` : `Vercel a répondu HTTP ${reponse.status}.`,
    );
  }

  return corps as T;
}

/* =========================================================================
   Projet et redéploiement
   ========================================================================= */

type ProjetVercel = { name?: unknown };

export async function lireNomProjetVercel(
  projectId: string,
  jetons: AccesVercel,
): Promise<string | null> {
  const projet = await appelerVercel<ProjetVercel>(urlProjet("/v9/projects/{projectId}", projectId, jetons.teamId), jetons);
  return typeof projet.name === "string" && projet.name.trim() ? projet.name : null;
}

type ListeDeploiements = { deployments?: unknown };

export type DeploiementRacine = {
  id: string;
  readyState: string | null;
  createdAt: number | null;
};

export type DeploiementProdReussi = {
  id: string;
  target: string | null;
  readyState: string | null;
  createdAt: number | null;
};

/**
 * Le dernier déploiement de production READY. C'est la source du
 * redéploiement : on reconstruit EXACTEMENT le même code, avec la
 * configuration courante du projet, plutôt que la tête de branche.
 */
export async function lireDernierDeploiementProduction(
  projectId: string,
  jetons: AccesVercel,
): Promise<DeploiementProdReussi | null> {
  const url = urlProjet("/v6/deployments", projectId, jetons.teamId);
  url.searchParams.set("projectId", projectId);
  url.searchParams.set("target", "production");
  url.searchParams.set("state", "READY");
  url.searchParams.set("limit", "1");
  const corps = await appelerVercel<ListeDeploiements>(url, jetons);
  const deploiements = Array.isArray(corps.deployments) ? corps.deployments : [];
  const premier = deploiements[0] as Record<string, unknown> | undefined;
  if (!premier) return null;
  const id = typeof premier.uid === "string" ? premier.uid : typeof premier.id === "string" ? premier.id : null;
  if (!id) return null;
  const readyState = typeof premier.readyState === "string" ? premier.readyState : null;
  const target = typeof premier.target === "string" ? premier.target : null;
  const createdAt = typeof premier.createdAt === "number" ? premier.createdAt : null;
  return { id, target, readyState, createdAt };
}

export type NouveauDeploiement = {
  id: string;
  url: string | null;
  readyState: string | null;
  inspectorUrl: string | null;
};

export async function redeploiementProduction(
  projectId: string,
  nomProjet: string,
  deploymentId: string,
  jetons: AccesVercel,
): Promise<NouveauDeploiement> {
  const url = urlProjet("/v13/deployments", projectId, jetons.teamId);
  url.searchParams.set("forceNew", "1");
  const corps = await appelerVercel<{
    id?: unknown;
    url?: unknown;
    readyState?: unknown;
    inspectorUrl?: unknown;
  }>(url, jetons, {
    method: "POST",
    coros: { name: nomProjet, project: projectId, deploymentId, target: "production" },
  });
  if (typeof corps.id !== "string") {
    throw new ErreurVercel(502, "Vercel n’a pas renvoyé l’identifiant du déploiement.");
  }
  return {
    id: corps.id,
    url: typeof corps.url === "string" ? corps.url : null,
    readyState: typeof corps.readyState === "string" ? corps.readyState : null,
    inspectorUrl: typeof corps.inspectorUrl === "string" ? corps.inspectorUrl : null,
  };
}

/* =========================================================================
   Variables d'environnement — valeurs jamais renvoyées
   ========================================================================= */

export const CIBLES_ENV = ["production", "preview", "development"] as const;
export type CibleEnvironnementVercel = (typeof CIBLES_ENV)[number];

export type VariableEnvironnement = {
  id: string;
  key: string;
  target: CibleEnvironnementVercel[];
  type: string | null;
  createdAt: number | null;
  updatedAt: number | null;
};

function ciblesValides(cible: unknown): CibleEnvironnementVercel[] {
  if (!Array.isArray(cible)) return [];
  return cible.filter((valeur): valeur is CibleEnvironnementVercel =>
    typeof valeur === "string" && (CIBLES_ENV as readonly string[]).includes(valeur));
}

export async function lireVariablesEnvironnement(
  projectId: string,
  jetons: AccesVercel,
): Promise<VariableEnvironnement[]> {
  const url = urlProjet("/v9/projects/{projectId}/env", projectId, jetons.teamId);
  url.searchParams.set("limit", "100");
  const corps = await appelerVercel<{ envs?: unknown }>(url, jetons);
  const envs = Array.isArray(corps.envs) ? corps.envs : [];
  return envs.flatMap((brut) => {
    const entree = brut as Record<string, unknown> | null;
    if (!entree) return [];
    /** La valeur, si Vercel la renvoyait un jour, ne quitte jamais le serveur. */
    delete entree.value;
    const id = typeof entree.id === "string" ? entree.id : null;
    const key = typeof entree.key === "string" ? entree.key : null;
    if (!id || !key) return [];
    return [{
      id,
      key,
      target: ciblesValides(entree.target),
      type: typeof entree.type === "string" ? entree.type : null,
      createdAt: typeof entree.createdAt === "number" ? entree.createdAt : null,
      updatedAt: typeof entree.updatedAt === "number" ? entree.updatedAt : null,
    }];
  });
}

export const CLE_ENV_ECART = /^[A-Za-z_][A-Za-z0-9_.-]{0,199}$/;

/**
 * Réponse réelle de Vercel pour la création : `{ created: {...}, failed: [...] }`.
 * La réponse contient le CHIFFRÉ de la valeur — il n’est ni relayé, ni journalisé.
 * `failed` non vide signifie que la cible a été refusée (ex. clé déjà présente) :
 * la création échouée est signalée telle quelle.
 */
export async function creerVariableEnvironnement(
  projectId: string,
  jetons: AccesVercel,
  entree: { key: string; value: string; target: CibleEnvironnementVercel[] },
): Promise<VariableEnvironnement> {
  const url = urlProjet("/v10/projects/{projectId}/env", projectId, jetons.teamId);
  const corps = await appelerVercel<{
    created?: {
      id?: unknown;
      key?: unknown;
      createdAt?: unknown;
      updatedAt?: unknown;
    };
    failed?: unknown;
  }>(url, jetons, {
    method: "POST",
    coros: {
      key: entree.key,
      value: entree.value,
      target: entree.target,
      /** `encrypted` : Vercel chiffre au repos ; la valeur ne peut pas être relue via l’API. */
      type: "encrypted",
    },
  });

  const failed = Array.isArray(corps.failed) ? corps.failed : [];
  if (failed.length > 0) {
    const premier = failed[0] as Record<string, unknown> | null;
    const raison = premier && typeof premier.value === "string" ? premier.value
      : premier && typeof premier.message === "string" ? premier.message
        : null;
    throw new ErreurVercel(
      409,
      raison ? `Vercel refuse : ${raison.slice(0, 300)}` : "Vercel refuse la création pour une cible déjà pourvue.",
    );
  }
  const created = corps.created;
  const id = created && typeof created.id === "string" ? created.id : null;
  if (!id) throw new ErreurVercel(502, "Vercel n’a pas renvoyé l’identifiant de la variable.");
  return {
    id,
    key: typeof created?.key === "string" ? created.key : entree.key,
    target: entree.target,
    type: "encrypted",
    createdAt: typeof created?.createdAt === "number" ? created.createdAt : null,
    updatedAt: typeof created?.updatedAt === "number" ? created.updatedAt : null,
  };
}

export async function mettreAJourVariableEnvironnement(
  projectId: string,
  jetons: AccesVercel,
  varId: string,
  entree: { value?: string; target?: CibleEnvironnementVercel[]; key?: string },
): Promise<void> {
  const finale = urlAvecElement("/v9/projects/{projectId}/env/{varId}", projectId, varId, jetons.teamId);
  const coros: Record<string, unknown> = {};
  if (entree.key !== undefined) coros.key = entree.key;
  if (entree.value !== undefined) coros.value = entree.value;
  if (entree.target !== undefined) coros.target = entree.target;
  /** `type` n’est PAS renvoyé : la valeur remplace, le type chiffré de la variable existante est conservé. */
  await appelerVercel<Record<string, unknown>>(finale, jetons, { method: "PATCH", coros });
}

export async function supprimerVariableEnvironnement(
  projectId: string,
  jetons: AccesVercel,
  varId: string,
): Promise<void> {
  const finale = urlAvecElement("/v9/projects/{projectId}/env/{varId}", projectId, varId, jetons.teamId);
  await appelerVercel<Record<string, unknown>>(finale, jetons, { method: "DELETE" });
}

/* =========================================================================
   Domaines
   ========================================================================= */

export type DomaineProjet = {
  name: string;
  apexName: string | null;
  verified: boolean;
  gitBranch: string | null;
  createdAt: number | null;
  updatedAt: number | null;
};

export type DefiDomaine = { type: string | null; domain: string | null; value: string | null; reason: string | null };

export async function lireDomainesProjet(
  projectId: string,
  jetons: AccesVercel,
): Promise<DomaineProjet[]> {
  const url = urlProjet("/v9/projects/{projectId}/domains", projectId, jetons.teamId);
  const corps = await appelerVercel<{ domains?: unknown }>(url, jetons);
  const domaines = Array.isArray(corps.domains) ? corps.domains : [];
  return domaines.flatMap((brut) => {
    const entree = brut as Record<string, unknown> | null;
    if (!entree) return [];
    const name = typeof entree.name === "string" ? entree.name : null;
    if (!name) return [];
    return [{
      name,
      apexName: typeof entree.apexName === "string" ? entree.apexName : null,
      verified: entree.verified === true,
      gitBranch: typeof entree.gitBranch === "string" && entree.gitBranch ? entree.gitBranch : null,
      createdAt: typeof entree.createdAt === "number" ? entree.createdAt : null,
      updatedAt: typeof entree.updatedAt === "number" ? entree.updatedAt : null,
    }];
  });
}

export type ResultatAjoutDomaine = {
  domaine: DomaineProjet;
  verification: DefiDomaine[];
};

export async function ajouterDomaineProjet(
  projectId: string,
  jetons: AccesVercel,
  name: string,
): Promise<ResultatAjoutDomaine> {
  const url = urlProjet("/v10/projects/{projectId}/domains", projectId, jetons.teamId);
  const corps = await appelerVercel<Record<string, unknown>>(url, jetons, {
    method: "POST",
    coros: { name },
  });
  const verificationBrute = Array.isArray(corps.verification) ? corps.verification : [];
  const verification: DefiDomaine[] = verificationBrute.flatMap((brut) => {
    const entree = brut as Record<string, unknown> | null;
    if (!entree) return [];
    return [{
      type: typeof entree.type === "string" ? entree.type : null,
      domain: typeof entree.domain === "string" ? entree.domain : null,
      value: typeof entree.value === "string" ? entree.value : null,
      reason: typeof entree.reason === "string" ? entree.reason : null,
    }];
  });
  return {
    domaine: {
      name: typeof corps.name === "string" ? corps.name : name,
      apexName: typeof corps.apexName === "string" ? corps.apexName : null,
      verified: corps.verified === true,
      gitBranch: typeof corps.gitBranch === "string" && corps.gitBranch ? corps.gitBranch : null,
      createdAt: typeof corps.createdAt === "number" ? corps.createdAt : null,
      updatedAt: typeof corps.updatedAt === "number" ? corps.updatedAt : null,
    },
    verification,
  };
}

export async function verifierDomaineProjet(
  projectId: string,
  jetons: AccesVercel,
  domaine: string,
): Promise<{ verified: boolean; verification: DefiDomaine[] }> {
  const finale = urlAvecElement("/v9/projects/{projectId}/domains/{domaine}/verify", projectId, domaine, jetons.teamId);
  const corps = await appelerVercel<Record<string, unknown>>(finale, jetons, { method: "POST" });
  const verificationBrute = Array.isArray(corps.verification) ? corps.verification : [];
  const verification: DefiDomaine[] = verificationBrute.flatMap((brut) => {
    const entree = brut as Record<string, unknown> | null;
    if (!entree) return [];
    return [{
      type: typeof entree.type === "string" ? entree.type : null,
      domain: typeof entree.domain === "string" ? entree.domain : null,
      value: typeof entree.value === "string" ? entree.value : null,
      reason: typeof entree.reason === "string" ? entree.reason : null,
    }];
  });
  return { verified: corps.verified === true, verification };
}

export async function supprimerDomaineProjet(
  projectId: string,
  jetons: AccesVercel,
  domaine: string,
): Promise<void> {
  const finale = urlAvecElement("/v9/projects/{projectId}/domains/{domaine}", projectId, domaine, jetons.teamId);
  await appelerVercel<Record<string, unknown>>(finale, jetons, { method: "DELETE" });
}

/** 409 : la variable existe déjà pour cette cible. Le message guide vers « Remplacer ». */
export function estConflitVercel(erreur: unknown): boolean {
  return erreur instanceof ErreurVercel && erreur.statut === 409;
}

/* =========================================================================
   Promotion et annulation de déploiements
   ========================================================================= */

export type DeploiementLus = {
  id: string;
  projectId: string | null;
  target: string | null;
  readyState: string | null;
};

export async function lireDeploiement(
  deploymentId: string,
  jetons: AccesVercel,
): Promise<DeploiementLus | null> {
  const url = urlAvecElement("/v13/deployments/{varId}", "", deploymentId, jetons.teamId);
  const corps = await appelerVercel<Record<string, unknown>>(url, jetons).catch((erreur: unknown) => {
    if (erreur instanceof ErreurVercel && erreur.statut === 404) return null;
    throw erreur;
  });
  if (!corps) return null;
  /** Le projet Vercel du déploiement n'est PAS relayé à l'appelant : seuls les champs utiles sortent. */
  return {
    id: typeof corps.id === "string" ? corps.id : deploymentId,
    projectId: typeof corps.projectId === "string" ? corps.projectId : null,
    target: typeof corps.target === "string" ? corps.target : null,
    readyState: typeof corps.readyState === "string" ? corps.readyState : null,
  };
}

/**
 * Pointe le trafic de production sur un déploiement existant — ce que fait le
 * bouton « Promote to Production » de Vercel. AUCUN rebuild n'est déclenché.
 * Le déploiement visé doit appartenir AU MÊME projet et être une READY de
 * production : un promote croisé projet/équipe ciblerait le mauvais projet.
 */
export async function promouvoirDeploiementProduction(
  projectId: string,
  deploymentId: string,
  jetons: AccesVercel,
): Promise<void> {
  const url = urlAvecElement("/v10/projects/{projectId}/promote/{deploiement}", projectId, deploymentId, jetons.teamId);
  await appelerVercel<Record<string, unknown>>(url, jetons, { method: "POST" });
}

/** Annule un déploiement en cours. 400 si Vercel le considère terminé. */
export async function annulerDeploiement(
  deploymentId: string,
  jetons: AccesVercel,
): Promise<{ readyState: string | null }> {
  const url = urlAvecElement("/v12/deployments/{varId}/cancel", "", deploymentId, jetons.teamId);
  const corps = await appelerVercel<Record<string, unknown>>(url, jetons, { method: "PATCH" });
  return { readyState: typeof corps.readyState === "string" ? corps.readyState : null };
}
