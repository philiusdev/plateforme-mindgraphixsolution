import { MGS_API_URL } from "./server.ts";

/**
 * Lectures de sante et d'administration aupres de `mgs-vps`.
 *
 * Depuis la bascule, mgs est la source de verite : la console ne lit plus
 * Supabase pour la sante, le monitoring ni les analytics. Ce module ne fait
 * que poser les deux gestes communs a ces lectures :
 *
 *   /health          sonde publique : service vivant, base joignable ;
 *   /v1/admin/...    lectures d'administration, avec la session de l'appelant.
 *
 * Aucun secret n'est lu ici. Les en-tetes de session viennent de la requete
 * entrante et ne sont jamais fabriques a partir de variables d'environnement.
 * Une lecture qui echoue rend un code et une raison explicites : l'appelant
 * doit pouvoir afficher « indisponible » sans inventer une valeur.
 */

export type SondeMgs = {
  disponible: boolean;
  service: string | null;
  version: string | null;
  base: "up" | "down" | "inconnue";
  httpStatus: number | null;
  duree_ms: number;
  raison?: "reseau" | "delai" | "reponse_illisible";
};

/** Delai par defaut d'une sonde : assez pour un demarrage a froid, borne pour l'ecran. */
const DELAI_SONDE_MS = 3_500;

/** Delai par defaut d'une lecture d'administration. */
const DELAI_LECTURE_MS = 5_000;

function delaiDepasse(erreur: unknown): boolean {
  return erreur instanceof Error && (erreur.name === "AbortError" || erreur.name === "TimeoutError");
}

/**
 * Interroge `/health` de mgs.
 *
 * `disponible` dit que l'API a repondu avec un corps JSON valide, pas que la
 * base va bien : `base` porte ce second fait. C'est ce qui permet a l'ecran de
 * distinguer « mgs est tombe » de « mgs repond mais sa base est tombe ».
 */
export async function sonderMgs(delaiMs = DELAI_SONDE_MS): Promise<SondeMgs> {
  const depart = Date.now();
  const controleur = new AbortController();
  const minuteur = setTimeout(() => controleur.abort(), delaiMs);
  try {
    const reponse = await fetch(`${MGS_API_URL}/health`, {
      headers: { accept: "application/json" },
      cache: "no-store",
      redirect: "manual",
      signal: controleur.signal,
    });
    const corps = (await reponse.json().catch(() => null)) as {
      ok?: unknown;
      service?: unknown;
      version?: unknown;
      base?: unknown;
    } | null;

    if (!corps || typeof corps !== "object" || typeof corps.ok !== "boolean") {
      return {
        disponible: false,
        service: null,
        version: null,
        base: "inconnue",
        httpStatus: reponse.status,
        duree_ms: Date.now() - depart,
        raison: "reponse_illisible",
      };
    }

    return {
      disponible: true,
      service: typeof corps.service === "string" ? corps.service : null,
      version: typeof corps.version === "string" ? corps.version : null,
      base: corps.base === "up" ? "up" : corps.base === "down" ? "down" : "inconnue",
      httpStatus: reponse.status,
      duree_ms: Date.now() - depart,
    };
  } catch (erreur) {
    return {
      disponible: false,
      service: null,
      version: null,
      base: "inconnue",
      httpStatus: null,
      duree_ms: Date.now() - depart,
      raison: delaiDepasse(erreur) ? "delai" : "reseau",
    };
  } finally {
    clearTimeout(minuteur);
  }
}

export type LectureMgs<T> =
  | { ok: true; statut: number; donnees: T }
  | { ok: false; statut: number | null; code: string; raison: string };

function messageErreur(corps: unknown): { code?: string; message?: string } {
  if (!corps || typeof corps !== "object" || !("error" in corps)) return {};
  const erreur = (corps as { error?: unknown }).error;
  if (typeof erreur === "string") return { message: erreur };
  if (!erreur || typeof erreur !== "object") return {};
  const objet = erreur as { code?: unknown; message?: unknown };
  return {
    code: typeof objet.code === "string" ? objet.code : undefined,
    message: typeof objet.message === "string" ? objet.message : undefined,
  };
}

/**
 * Lit un endpoint JSON de mgs avec les en-tetes fournis.
 *
 * `search` est la query string deja encodee, avec son `?` s'il y en a un.
 * Les en-tetes ne sont pas reconstruits : l'appelant decide quels en-tetes de
 * session relayer. Une reponse non JSON est une reponse illisible, jamais un
 * succes vide.
 */
export async function lireMgsJson<T>(
  chemin: string,
  options: { entetes?: Headers; search?: string; delaiMs?: number } = {},
): Promise<LectureMgs<T>> {
  const { entetes, search = "", delaiMs = DELAI_LECTURE_MS } = options;
  const controleur = new AbortController();
  const minuteur = setTimeout(() => controleur.abort(), delaiMs);
  const entetesEnvoi = new Headers(entetes);
  entetesEnvoi.set("accept", "application/json");

  let reponse: Response;
  try {
    reponse = await fetch(`${MGS_API_URL}${chemin}${search}`, {
      method: "GET",
      headers: entetesEnvoi,
      cache: "no-store",
      redirect: "manual",
      signal: controleur.signal,
    });
  } catch (erreur) {
    clearTimeout(minuteur);
    return {
      ok: false,
      statut: null,
      code: delaiDepasse(erreur) ? "MGS_DELAI" : "MGS_INJOIGNABLE",
      raison:
        delaiDepasse(erreur)
          ? "L’API mgs n’a pas répondu dans le délai imparti."
          : "L’API mgs ne répond pas.",
    };
  }

  try {
    const type = reponse.headers.get("content-type") ?? "";
    const corps = type.toLowerCase().includes("application/json")
      ? await reponse.json().catch(() => null)
      : null;

    if (!reponse.ok) {
      const erreur = messageErreur(corps);
      return {
        ok: false,
        statut: reponse.status,
        code: erreur.code ?? (reponse.status === 401 ? "NON_AUTORISE" : "MGS_REFUS"),
        raison: erreur.message ?? "La demande adressée à mgs a été refusée.",
      };
    }

    if (corps === null) {
      return {
        ok: false,
        statut: reponse.status,
        code: "MGS_REPONSE_ILLISIBLE",
        raison: "La réponse de mgs est illisible.",
      };
    }

    return { ok: true, statut: reponse.status, donnees: corps as T };
  } finally {
    clearTimeout(minuteur);
  }
}

/**
 * En-tetes de session a relayer vers mgs, et eux seuls.
 *
 * Le cookie porte la session Better Auth ; `authorization` couvre les appels
 * d'API par jeton. On ne recopie ni `host`, ni un secret de cron, ni le reste
 * de la requete : une route de la console ne doit pas transformer son propre
 * en-tete d'autorisation en acces administrateur chez mgs.
 */
export function entetesSession(source: Headers): Headers {
  const entetes = new Headers();
  const cookie = source.get("cookie");
  if (cookie) entetes.set("cookie", cookie);
  const authorization = source.get("authorization");
  if (authorization) entetes.set("authorization", authorization);
  return entetes;
}
