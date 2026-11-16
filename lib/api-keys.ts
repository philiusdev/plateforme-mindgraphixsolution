import { createHash, randomBytes, timingSafeEqual } from "node:crypto";

import type { SupabaseClient } from "@supabase/supabase-js";

/**
 * Cles API des sites : creation, verification et cycle de vie.
 *
 * ---------------------------------------------------------------------------
 * POURQUOI CE MODULE ET PAS `lib/api-keys/manager.ts`
 * ---------------------------------------------------------------------------
 * `lib/api-keys/manager.ts` est le vestige d'une gestion cles cote sites,
 * jamais reliee a une table existante : ses fonctions repondaient fail-closed
 * en production. Ce module-ci est l'implementation reelle, appuyee sur la
 * table `public.api_keys` (migration 202611160003_api_keys.sql). Les deux
 * coexistent ; l'ancien repertoire n'est pas importe par les routes livrees
 * ici.
 *
 * ---------------------------------------------------------------------------
 * INVARIANTS
 * ---------------------------------------------------------------------------
 * - Le secret ne quitte jamais le serveur en stockage : la base ne garde que
 *   son empreinte SHA-256 hexadecimale (`key_hash`), comparee en temps
 *   constant. AES n'est volontairement pas applique au secret.
 * - Une seule cle active par site (index partiel unique cote base) ; la
 *   rotation remplace l'ancienne dans la MEME transaction que l'insertion de
 *   la nouvelle (fonction SQL `rotater_cle_api_site`) : il n'existe jamais
 *   d'etat intermediaire sans cle ou avec deux cles actives. L'ancienne
 *   passe `active = false` avec `replaced_at` renseigne et reste utilisable
 *   jusqu'a `grace_until` (grace courte, 24 h par defaut, configurable par
 *   MGS_API_KEY_ROTATION_GRACE_HEURES) ; au-dela, elle est refusee.
 * - La cle en clair n'est rendue qu'une seule fois, a la rotation ; elle ne
 *   peut pas etre rattachee a une ligne apres coup.
 * - `key_id_encrypted` porte le prefixe public (16 premiers caracteres) :
 *   de quoi reconnaitre la cle dans la console, sans y loger le secret.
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

type Client = SupabaseClient<any, any, any>;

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
 * Rotation atomique de la cle du site : l'ancienne cle active est marquee
 * remplacee (elle reste utilisable `graceHeures`, 24 par defaut) et la
 * nouvelle est inseree dans la meme transaction (fonction SQL
 * `rotater_cle_api_site`). La cle en clair n'existe que dans la reponse.
 */
export async function rotaterCleApi(
  supabase: Client,
  options: { siteId: string; tenantId: string; label?: string | null; graceHeures?: number },
): Promise<ResultatRotationCleApi> {
  const key = genererCleApi();
  const keyHash = hacherCleApi(key);
  const prefixe = prefixeCleApi(key);
  const label = options.label?.trim() ? options.label.trim() : null;
  const demandees = options.graceHeures;
  const graceHeures =
    typeof demandees === "number" && Number.isFinite(demandees)
      ? Math.min(GRACE_ROTATION_CLE_API_HEURES_MAX, Math.max(0, Math.floor(demandees)))
      : lireGraceRotationCleApiHeures();

  const { data, error } = await supabase.rpc("rotater_cle_api_site", {
    p_site_id: options.siteId,
    p_tenant_id: options.tenantId,
    p_label: label,
    p_key_id_encrypted: prefixe,
    p_key_hash: keyHash,
    p_grace: `${graceHeures} hours`,
  });
  if (error) {
    console.error("[mgs-api-keys] Rotation impossible.", error.message ?? error);
    return { ok: false, raison: "rotation_refusee" };
  }

  const resultat = (Array.isArray(data) ? data[0] : data) as
    | { resultat?: string; id?: string; created_at?: string; grace_until?: string }
    | null;
  if (resultat?.resultat === "site_introuvable") {
    return { ok: false, raison: "site_introuvable" };
  }
  if (resultat?.resultat !== "cle_api_rotationnee" || typeof resultat.id !== "string") {
    console.error("[mgs-api-keys] Resultat de rotation illisible.", resultat);
    return { ok: false, raison: "rotation_refusee" };
  }

  return {
    ok: true,
    cle: {
      id: resultat.id,
      siteId: options.siteId,
      tenantId: options.tenantId,
      label,
      prefixe,
      createdAt: resultat.created_at ?? new Date().toISOString(),
      key,
      graceJusquA: typeof resultat.grace_until === "string" ? resultat.grace_until : null,
    },
  };
}

/**
 * Revoque une cle (active ou deja revoquee). La ligne est conservee pour
 * l'audit : `active = false`, `revoked_at` renseigne s'il ne l'etait pas.
 * Idempotente : une revocation concurrente ne leve pas, elle rapporte
 * `dejaRevoquee`.
 */
export async function revoquerCleApi(
  supabase: Client,
  keyId: string,
): Promise<ResultatRevocationCleApi> {
  const { data: cle, error: erreurLecture } = await supabase
    .from("api_keys")
    .select("id,active,revoked_at")
    .eq("id", keyId)
    .maybeSingle();
  if (erreurLecture) {
    console.error("[mgs-api-keys] Lecture de la cle impossible.", erreurLecture.message ?? erreurLecture);
    return { ok: false, raison: "revocation_echouee" };
  }
  if (!cle) {
    return { ok: false, raison: "cle_introuvable" };
  }
  const avant = { active: Boolean(cle.active), revoked_at: cle.revoked_at ?? null };
  if (cle.revoked_at) {
    return { ok: true, dejaRevoquee: true, avant };
  }

  const { data: lignes, error } = await supabase
    .from("api_keys")
    .update({ active: false, revoked_at: new Date().toISOString() })
    .eq("id", keyId)
    .is("revoked_at", null)
    .select("id");
  if (error) {
    console.error("[mgs-api-keys] Revocation impossible.", error.message ?? error);
    return { ok: false, raison: "revocation_echouee" };
  }

  return { ok: true, dejaRevoquee: !lignes || lignes.length === 0, avant };
}

/**
 * Liste plate des cles (actives, remplacees et revoquees), plus recentes
 * d'abord. Le hash n'est JAMAIS selectionne ; le prefixe public suffit a
 * reconnaitre une cle. Sans `siteId`, liste tous les espaces (console) ;
 * avec `siteId`, ne renvoie que les cles du site (routes v1 du site lui-meme).
 */
export async function listerClesApi(
  supabase: Client,
): Promise<{ cles: CleApiListee[]; error?: string }> {
  return listerCles(supabase);
}

/** Liste des cles d'un site precis : jamais celles des autres espaces. */
export async function listerClesSite(
  supabase: Client,
  siteId: string,
): Promise<{ cles: CleApiListee[]; error?: string }> {
  return listerCles(supabase, siteId);
}

async function listerCles(
  supabase: Client,
  siteId?: string,
): Promise<{ cles: CleApiListee[]; error?: string }> {
  let requete = supabase
    .from("api_keys")
    .select(
      "id,site_id,tenant_id,label,key_id_encrypted,active,last_used_at,created_at,revoked_at,replaced_at,grace_until,last_usage_request_count,site:sites(name)",
    )
    .order("created_at", { ascending: false });
  if (typeof siteId === "string" && siteId) {
    requete = requete.eq("site_id", siteId);
  }
  const { data, error } = await requete;
  if (error) {
    console.error("[mgs-api-keys] Liste des cles impossible.", error.message ?? error);
    return { cles: [], error: "liste_indisponible" };
  }

  const cles = (data ?? []).map((ligne) => ({
    id: String(ligne.id),
    siteId: String(ligne.site_id),
    tenantId: String(ligne.tenant_id),
    label: (ligne.label ?? null) as string | null,
    prefixe: (ligne.key_id_encrypted ?? null) as string | null,
    active: Boolean(ligne.active),
    lastUsedAt: (ligne.last_used_at ?? null) as string | null,
    createdAt: String(ligne.created_at),
    revokedAt: (ligne.revoked_at ?? null) as string | null,
    replacedAt: (ligne.replaced_at ?? null) as string | null,
    graceUntil: (ligne.grace_until ?? null) as string | null,
    statut: statutCleApi(ligne),
    siteName: extraireNomSite(ligne.site),
    compteurUtilisation: compteurLisible(ligne.last_usage_request_count),
  }));

  return { cles };
}

/**
 * Note le dernier usage d'une cle (best effort, silencieux en echec).
 *
 * Depuis 202611160007, l'appel passe par la fonction `noter_usage_cle_api` :
 * un seul UPDATE atomique qui pose `last_used_at` et incremente
 * `last_usage_request_count`, limite aux cles encore utilisables (actives,
 * ou remplacees en grace, jamais revoquees). Aucune donnee de requete — pas
 * d'user-agent, pas d'IP, pas d'URL — n'est persistee ici : seule la date
 * et un entier comptent. Son echec est consigne au journal serveur et ne
 * change pas le resultat metier de l'appel.
 */
export async function marquerCleApiUtilisee(
  supabase: Client,
  keyId: string,
): Promise<{ ok: boolean }> {
  const { error } = await supabase.rpc("noter_usage_cle_api", {
    p_key_id: keyId,
  });
  if (error) {
    console.error("[mgs-api-keys] Note d'usage impossible.", error.message ?? error);
    return { ok: false };
  }
  return { ok: true };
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
 * automatique — rien n'est revoque ni supprime pour ce motif, la console
 * affiche l'alerte et un humain arbitre.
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

function compteurLisible(valeur: unknown): number {
  const nombre = typeof valeur === "number" ? valeur : Number(valeur);
  if (!Number.isFinite(nombre) || nombre <= 0) return 0;
  return Math.floor(nombre);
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
