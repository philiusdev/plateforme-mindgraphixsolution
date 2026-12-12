/**
 * Le vocabulaire partage des integrations d'un site.
 *
 * ---------------------------------------------------------------------------
 * POURQUOI CE FICHIER
 * ---------------------------------------------------------------------------
 * L'onglet Developpement et la fiche d'un site lisent la meme route
 * (`/api/admin/sites/integrations`) et doivent nommer les memes etats de la
 * meme facon. Deux copies de `statutLisible()` auraient fini par dire
 * « En cours » d'un cote et « BUILDING » de l'autre. Les types et les
 * traducteurs vivent donc ici, et les deux ecrans les importent.
 */

import type { Ton } from "@/components/ui";

export type Deployment = {
  id: string;
  url: string | null;
  status: string;
  target: string | null;
  created_at: number | null;
  commit: string | null;
  branch: string | null;
};

export type EvenementVercel = {
  event_id: string;
  event_type: string;
  deployment_id: string;
  status: string;
  target: string | null;
  created_at: string;
};

export type BrancheGitHub = { name: string; commit: string | null };

export type CommitGitHub = {
  sha: string;
  message: string;
  url: string;
  committed_at: string | null;
};

export type EtatCi = "reussie" | "en_cours" | "echec" | "aucune";

export type PullRequestGitHub = {
  number: number;
  title: string;
  url: string;
  draft: boolean;
  head_branch: string;
  base_branch: string;
  head_sha: string | null;
  ci: EtatCi | null;
};

export type SupabaseCounts = {
  tickets: number | null;
  requests: number | null;
  leads: number | null;
  deployments: number | null;
  credentials: number | null;
};

export type SupabaseEtat = {
  configured: boolean;
  shared: boolean;
  project: { url: string; ref: string | null } | null;
  latency_ms: number | null;
  error: string | null;
  counts: SupabaseCounts | null;
};

export type Integrations = {
  site: { id: string; name: string };
  github: {
    repository: {
      name: string;
      url: string;
      default_branch: string | null;
      branches: BrancheGitHub[];
      commits: CommitGitHub[];
      pull_requests: PullRequestGitHub[];
    } | null;
    error: string | null;
  };
  vercel: {
    deployments: Deployment[];
    pagination: { next: number | null };
    error: string | null;
    history?: EvenementVercel[];
    history_error?: string | null;
  };
  supabase: SupabaseEtat;
};

const FORMAT_DATE_HEURE = new Intl.DateTimeFormat("fr-FR", {
  dateStyle: "medium",
  timeStyle: "short",
});

/** Vercel date ses deploiements en millisecondes, le reste en ISO. */
export function dateDeploiement(timestamp: number | null): string {
  if (!timestamp || !Number.isFinite(timestamp)) return "Date inconnue";
  return FORMAT_DATE_HEURE.format(timestamp);
}

export function dateIso(valeur: string | null): string {
  if (!valeur) return "Date inconnue";
  const date = new Date(valeur);
  if (!Number.isFinite(date.getTime())) return "Date inconnue";
  return FORMAT_DATE_HEURE.format(date);
}

export function latence(valeur: number | null): string {
  if (typeof valeur !== "number" || !Number.isFinite(valeur)) return "—";
  return `${new Intl.NumberFormat("fr-FR").format(valeur)} ms`;
}

const LIBELLE_CIBLE: Record<string, string> = {
  production: "Production",
  preview: "Prévisualisation",
  development: "Développement",
};

export function libelleCible(value: string | null | undefined): string {
  if (!value) return "Cible inconnue";
  return LIBELLE_CIBLE[value] ?? value;
}

const LIBELLE_TYPE_VARIABLE: Record<string, string> = {
  system: "Système",
  encrypted: "Chiffrée",
  plain: "En clair",
  sensitive: "Sensible",
};

export function libelleTypeVariable(value: string | null | undefined): string {
  if (!value) return "—";
  return LIBELLE_TYPE_VARIABLE[value] ?? value;
}

/**
 * Vocabulaire affiche d'un statut de deploiement : un seul traducteur.
 *
 * Les valeurs canoniques sont celles de la base (`deployment_status`) :
 * `queued`, `building`, `ready`, `error`, `canceled`. Les alias de l'API
 * Vercel (`INITIALIZING`, `DEPLOYING`, `FAILED`…) se replient sur le meme
 * libelle que leur valeur canonique, jamais sur le code brut recu. Toute
 * valeur inconnue — y compris une valeur ajoutee demain cote serveur —
 * rend « État à vérifier » : la console ne montre jamais un code technique
 * a la place d'un etat.
 */
const LIBELLE_STATUT_DEPLOIEMENT: Record<string, string> = {
  queued: "En file d’attente",
  building: "En construction",
  initializing: "Initialisation",
  deploying: "En construction",
  ready: "Prêt",
  error: "Échec du déploiement",
  failed: "Échec du déploiement",
  build_error: "Échec du déploiement",
  deployment_error: "Échec du déploiement",
  canceled: "Annulé",
  cancelled: "Annulé",
  blocked: "Bloqué",
  deleted: "Supprimé",
};

export function libelleStatutDeploiement(statut: string | null | undefined): string {
  const cle = typeof statut === "string" ? statut.trim().toLowerCase() : "";
  return LIBELLE_STATUT_DEPLOIEMENT[cle] ?? "État à vérifier";
}

/** Nom historique du meme traducteur, garde pour les appelants existants. */
export function statutLisible(status: string): string {
  return libelleStatutDeploiement(status);
}

export function lirePageDeploiementsVercel(payload: unknown): Integrations["vercel"] {
  if (!payload || typeof payload !== "object" || !("vercel" in payload)) {
    throw new Error("Réponse de pagination Vercel invalide.");
  }
  const candidate = payload.vercel;
  if (!candidate || typeof candidate !== "object") {
    throw new Error("Réponse de pagination Vercel invalide.");
  }
  const vercel = candidate as {
    deployments?: unknown;
    pagination?: unknown;
    error?: unknown;
  };
  if (typeof vercel.error === "string" && vercel.error) {
    throw new Error(vercel.error);
  }
  if (
    !Array.isArray(vercel.deployments) ||
    !vercel.pagination ||
    typeof vercel.pagination !== "object"
  ) {
    throw new Error("Réponse de pagination Vercel invalide.");
  }
  return candidate as Integrations["vercel"];
}

export function tonDeploiement(status: string): Ton {
  switch (status.trim().toUpperCase()) {
    case "READY":
      return "vert";
    case "ERROR":
    case "FAILED":
    case "BUILD_ERROR":
    case "DEPLOYMENT_ERROR":
    case "CANCELED":
    case "CANCELLED":
      return "rouge";
    case "BUILDING":
    case "QUEUED":
    case "INITIALIZING":
    case "DEPLOYING":
      return "orange";
    default:
      return "neutre";
  }
}

export function tonSupabase(etat: SupabaseEtat | null | undefined, erreur: string | null): Ton {
  if (erreur) return "rouge";
  if (!etat) return "neutre";
  if (!etat.configured) return "neutre";
  return etat.error ? "orange" : "vert";
}

export function libelleSupabase(etat: SupabaseEtat | null | undefined, erreur: string | null): string {
  if (erreur) return "Indisponible";
  if (!etat) return "Inconnu";
  if (!etat.configured) return "Non configuré";
  return etat.error ? "Partiel" : "Connecté";
}
