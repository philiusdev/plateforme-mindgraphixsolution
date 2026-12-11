import { createHash, randomBytes, timingSafeEqual } from "node:crypto";

/**
 * Cles API des sites : helpers purs conserves, couche base retiree.
 *
 * ---------------------------------------------------------------------------
 * CE QUI RESTE
 * ---------------------------------------------------------------------------
 * Generation, empreinte SHA-256, verification en temps constant, prefixe
 * public, grace de rotation lue depuis l'environnement et evaluation d'une
 * ligne de cle deja lue (statut, utilisabilite, anciennete, inactivite).
 * Ces fonctions pures servent encore aux appelants qui lisent leurs propres
 * lignes ; elles ne parlent a aucune base.
 *
 * ---------------------------------------------------------------------------
 * CE QUI EST RETIRE
 * ---------------------------------------------------------------------------
 * La rotation, la revocation, la liste et la note d'usage vivaient dans la
 * table `api_keys` de Supabase (RPC `rotater_cle_api_site`,
 * `noter_usage_cle_api`). Aucune cle active n'est connue en base et mgs
 * n'expose pas ce contrat : les fonctions correspondantes refusent donc
 * explicitement, sans toucher au client recu en premier parametre (conserve
 * dans les signatures pour ne pas casser les appelants encore en place).
 * Le remplacement reel est la rotation administree des identifiants
 * techniques du site (`POST /api/admin/sites/credential`, relais mgs).
 * Les routes `/api/v1/api-keys` et `/api/v1/sites/keys` repondent `410`
 * (voir `lib/arrets-console-payload.ts`).
 */

export const PREFIXE_CLE_API = "mgs_api_";
export const LONGUEUR_MINIMALE_CLE = 16;
export const LONGUEUR_MAXIMALE_CLE = 512;

/**
 * Grace de rotation par defaut : l'ancienne cle reste utilisable 24 heures.
 * Configurable cote serveur par MGS_API_KEY_ROTATION_GRACE_HEURES ; bornee a
 * 30 jours, parce qu'une grace plus longue n'est plus un sursis mais un
 * etat permanent. Une valeur illisible retombe sur le defaut, jamais sur
 * une grace infinie.
 */
export const GRACE_ROTATION_CLE_API_HEURES_DEFAUT = 24;
export const GRACE_ROTATION_CLE_API_HEURES_MAX = 24 * 30;

/** Lit la grace de rotation depuis l'environnement, validee et bornee. */
export function lireGraceRotationCleApiHeures(
  valeur: string | undefined = process.env.MGS_API_KEY_ROTATION_GRACE_HEURES,
): number {
  const brute = typeof valeur === "string" ? valeur.trim() : "";
  if (!brute) return GRACE_ROTATION_CLE_API_HEURES_DEFAUT;
  const nombre = Number(brute);
  if (!Number.isFinite(nombre) || nombre < 0) return GRACE_ROTATION_CLE_API_HEURES_DEFAUT;
  return Math.min(GRACE_ROTATION_CLE_API_HEURES_MAX, Math.floor(nombre));
}

/** Le clair ne vit que dans les reponses de creation ; jamais en base. */
export type CleApiCreee = {
  id: string;
  siteId: string;
  tenantId: string;
  label: string | null;
  prefixe: string;
  createdAt: string;
  /** Le jeton complet, renvoye une seule fois au site. */
  key: string;
  /** Jusqu'a quand l'ancienne cle (remplacee) reste utilisable ; null si inconnu. */
  graceJusquA: string | null;
};
export type ResultatRotationCleApi =
  | { ok: true; cle: CleApiCreee }
  | { ok: false; raison: "site_introuvable" | "rotation_refusee" };

export type ResultatRevocationCleApi =
  | { ok: true; dejaRevoquee: boolean; avant: { active: boolean; revoked_at: string | null } | null }
  | { ok: false; raison: "cle_introuvable" | "revocation_echouee" };

export type CleApiListee = {
  id: string;
  siteId: string;
  tenantId: string;
  label: string | null;
  prefixe: string | null;
  active: boolean;
  lastUsedAt: string | null;
  createdAt: string;
  revokedAt: string | null;
  /** Horodatage de la rotation qui a remplace cette cle ; null sinon. */
  replacedAt: string | null;
  /** Date limite de validite de la cle remplacee ; null sinon. */
  graceUntil: string | null;
  /** Etat reel derive de la ligne : active, remplacee ou revoquee. */
  statut: StatutCleApi;
  siteName: string | null;
  /** Nombre d'appels enregistres ; 0 pour les cles jamais utilisees ou anterieures a 202611160004. */
  compteurUtilisation: number;
};

/** Etat reel d'une cle API, derive des colonnes de la ligne. */
export type StatutCleApi = "active" | "remplacee" | "revoquee";

/**
 * Etat reel d'une cle : `revoquee` prime sur tout (une cle revoquee ne sert
 * jamais, meme en grace residuelle), puis `remplacee` (rotation, grace en
 * cours ou ecoulee), sinon `active`. Une ligne inactive sans marqueur — un
 * etat que rien ne produit desormais — est lue comme `revoquee` : on n'ouvre
 * pas un trou dans un cas illisible.
 */
export function statutCleApi(cle: {
  active?: unknown;
  revoked_at?: unknown;
  replaced_at?: unknown;
}): StatutCleApi {
  if (typeof cle.revoked_at === "string" && cle.revoked_at.length > 0) return "revoquee";
  if (typeof cle.replaced_at === "string" && cle.replaced_at.length > 0) return "remplacee";
  if (cle.active === true) return "active";
  return "revoquee";
}

export type EvaluationCleApi =
  | { utilisable: true; enGrace: boolean }
  | { utilisable: false; raison: "cle_revoquee" | "grace_expiree" | "cle_inactive" };

/**
 * Decide si une cle API peut authentifier une requete, a partir de sa ligne.
 *
 *   - revoquee (revoked_at renseigne) : refusee, meme en grace residuelle ;
 *   - active : acceptee ;
 *   - remplacee en grace (replaced_at renseigne, grace_until posterieur a
 *     maintenant) : acceptee, et l'appel se compte comme un usage en grace ;
 *   - remplacee sans grace en cours : refusee (`grace_expiree`, y compris si
 *     grace_until est illisible — le doute refuse) ;
 *   - inactive sans aucun marqueur : refusee (`cle_inactive`).
 */
export function evaluerCleApiUtilisable(
  cle: {
    active?: unknown;
    revoked_at?: unknown;
    replaced_at?: unknown;
    grace_until?: unknown;
  },
  maintenantMs: number = Date.now(),
): EvaluationCleApi {
  if (typeof cle.revoked_at === "string" && cle.revoked_at.length > 0) {
    return { utilisable: false, raison: "cle_revoquee" };
  }
  if (cle.active === true) {
    return { utilisable: true, enGrace: false };
  }
  const remplacee = typeof cle.replaced_at === "string" && cle.replaced_at.length > 0;
  const grace = typeof cle.grace_until === "string" ? Date.parse(cle.grace_until) : Number.NaN;
  if (remplacee && Number.isFinite(grace) && grace > maintenantMs) {
    return { utilisable: true, enGrace: true };
  }
  if (remplacee) {
    return { utilisable: false, raison: "grace_expiree" };
  }
  return { utilisable: false, raison: "cle_inactive" };
}

/** Une cle fraiche : `mgs_api_` suivi de 32 octets en base64url. */
export function genererCleApi(): string {
  return `${PREFIXE_CLE_API}${randomBytes(32).toString("base64url")}`;
}

/** Empreinte SHA-256 hexadecimale du jeton. Seule chose stockee cote base. */
export function hacherCleApi(cle: string): string {
  return createHash("sha256").update(cle, "utf8").digest("hex");
}

/** Prefixe public, utilise pour reconnaitre la cle sans divulguer son secret. */
export function prefixeCleApi(cle: string): string {
  return cle.slice(0, 16);
}

/**
 * Comparaison en temps constant de l'empreinte de la cle presentee avec
 * l'empreinte stockee. Renvoie false sans lever, quelle que soit la forme
 * des entrees : une empreinte stockee invalide est un refus, pas une erreur.
 */
export function verifierCleApi(cle: string, hashStocke: string): boolean {
  if (typeof cle !== "string" || typeof hashStocke !== "string") return false;
  if (cle.length < LONGUEUR_MINIMALE_CLE || cle.length > LONGUEUR_MAXIMALE_CLE) return false;
  if (!/^[a-f0-9]{64}$/.test(hashStocke)) return false;

  const candidat = createHash("sha256").update(cle, "utf8").digest("hex");
  const propose = Buffer.from(candidat, "hex");
  const stocke = Buffer.from(hashStocke, "hex");

  return propose.length === stocke.length && timingSafeEqual(propose, stocke);
}

/**
 * Rotation d'une cle API : retiree avec la table `api_keys`.
 *
 * Le premier parametre est conserve pour les appelants encore en place ;
 * il n'est jamais utilise. Aucune cle n'est creee ni tournee ici.
 */
export async function rotaterCleApi(
  _client: unknown,
  _options: { siteId: string; tenantId: string; label?: string | null; graceHeures?: number },
): Promise<ResultatRotationCleApi> {
  void _client;
  void _options;
  return { ok: false, raison: "rotation_refusee" };
}

/**
 * Revocation d'une cle API : retiree avec la table `api_keys`.
 * Aucune ligne n'est lue ni modifiee ici ; le refus est explicite.
 */
export async function revoquerCleApi(
  _client: unknown,
  _keyId: string,
): Promise<ResultatRevocationCleApi> {
  void _client;
  void _keyId;
  return { ok: false, raison: "revocation_echouee" };
}

/**
 * Liste plate des cles : retiree avec la table `api_keys`.
 * Renvoie la meme erreur explicite que l'ancienne panne de lecture,
 * sans jamais inventer une liste vide presentee comme reelle.
 */
export async function listerClesApi(
  _client: unknown,
): Promise<{ cles: CleApiListee[]; error?: string }> {
  void _client;
  return { cles: [], error: "liste_indisponible" };
}

/** Liste des cles d'un site : retiree, meme refus explicite que ci-dessus. */
export async function listerClesSite(
  _client: unknown,
  _siteId: string,
): Promise<{ cles: CleApiListee[]; error?: string }> {
  void _client;
  void _siteId;
  return { cles: [], error: "liste_indisponible" };
}

/**
 * Note du dernier usage d'une cle : retiree avec la table `api_keys`.
 * Best effort historique conserve dans la forme, mais aucun compteur
 * n'est incremente et le refus est remonte (`ok: false`).
 */
export async function marquerCleApiUtilisee(
  _client: unknown,
  _keyId: string,
): Promise<{ ok: boolean }> {
  void _client;
  void _keyId;
  return { ok: false };
}

/**
 * Seuils d'anciennete d'une cle API.
 *
 * Une cle produit vivante trop longtemps finit par circuler plus loin que son
 * usage initial : au-dela de 90 jours sans rotation, la console signale que
 * la rotation est conseillee ; un premier avertissement demarre a 60 jours.
 * La decision elle-meme reste humaine et volontaire : rien n'expire ni ne se
 * revoque automatiquement.
 */
export const AGE_AVERTISSEMENT_CLE_API_JOURS = 60;
export const AGE_CONSEILLEE_ROTATION_CLE_API_JOURS = 90;

const JOUR_MS = 24 * 60 * 60 * 1000;

export const SEUIL_INACTIVITE_CLE_API_JOURS = 30;

export type AlerteInactiviteCleApi = {
  /** true quand la reference (dernier usage, ou creation a defaut) est vieille de 30 jours ou plus. */
  inactive: boolean;
  /** Jours entiers sans usage ; null quand aucune date lisible n'est disponible. */
  joursSansUsage: number | null;
};

function instantLisible(valeur: unknown): number | null {
  if (typeof valeur !== "string") return null;
  const instant = Date.parse(valeur);
  return Number.isFinite(instant) ? instant : null;
}

/**
 * Signale une cle qui n'a pas servi depuis 30 jours (ou jamais, si elle
 * date de plus de 30 jours) : indicateur d'exploitation, pas une decision
 * automatique — rien n'expire ni ne se revoque automatiquement.
 *
 * Une date illisible ne produit jamais une fausse alerte : le jour est
 * `null` et `inactive` reste faux.
 */
export function evaluerInactiviteCleApi(
  lastUsedAt: unknown,
  createdAt: unknown,
  maintenantMs: number = Date.now(),
): AlerteInactiviteCleApi {
  const reference = instantLisible(lastUsedAt) ?? instantLisible(createdAt);
  if (reference === null) return { inactive: false, joursSansUsage: null };
  const jours = Math.max(0, Math.floor((maintenantMs - reference) / JOUR_MS));
  return { inactive: jours >= SEUIL_INACTIVITE_CLE_API_JOURS, joursSansUsage: jours };
}

/** Anciennete d'une cle, telle que la console la lit. */
export type AncienneteCleApi = {
  statut: "inconnue" | "recente" | "avertissement" | "ancienne";
  /** Jours entiers depuis la creation ; `null` quand la date est illisible. */
  joursDepuisCreation: number | null;
};

/**
 * Evalue l'age d'une cle API. Une date absente ou invalide ne produit jamais
 * une fausse alerte : elle rend `inconnue`, et la console le dit.
 */
export function evaluerAncienneteCleApi(
  createdAt: unknown,
  maintenantMs: number = Date.now(),
): AncienneteCleApi {
  const instant = typeof createdAt === "string" ? Date.parse(createdAt) : Number.NaN;
  if (!Number.isFinite(instant)) return { statut: "inconnue", joursDepuisCreation: null };
  const jours = Math.max(0, Math.floor((maintenantMs - instant) / JOUR_MS));
  if (jours >= AGE_CONSEILLEE_ROTATION_CLE_API_JOURS) {
    return { statut: "ancienne", joursDepuisCreation: jours };
  }
  if (jours >= AGE_AVERTISSEMENT_CLE_API_JOURS) {
    return { statut: "avertissement", joursDepuisCreation: jours };
  }
  return { statut: "recente", joursDepuisCreation: jours };
}

/** Extrait le nom de site d'une jointure `site:sites(name)` (tableau ou objet). */
export function extraireNomSite(site: unknown): string | null {
  if (!site || typeof site !== "object") return null;
  if (Array.isArray(site)) {
    const premier = site[0];
    return premier && typeof premier === "object" && typeof (premier as { name?: unknown }).name === "string"
      ? String((premier as { name: string }).name)
      : null;
  }
  const nom = (site as { name?: unknown }).name;
  return typeof nom === "string" ? nom : null;
}
