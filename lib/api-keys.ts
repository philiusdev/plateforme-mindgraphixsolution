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
 *   rotation revoque l'ancienne dans la MEME transaction que l'insertion de
 *   la nouvelle (fonction SQL `rotater_cle_api_site`) : il n'existe jamais
 *   d'etat intermediaire sans cle ou avec deux cles actives.
 * - La cle en clair n'est rendue qu'une seule fois, a la rotation ; elle ne
 *   peut pas etre rattachee a une ligne apres coup.
 * - `key_id_encrypted` porte le prefixe public (16 premiers caracteres) :
 *   de quoi reconnaitre la cle dans la console, sans y loger le secret.
 */

export const PREFIXE_CLE_API = "mgs_api_";
export const LONGUEUR_MINIMALE_CLE = 16;
export const LONGUEUR_MAXIMALE_CLE = 512;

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
  siteName: string | null;
  /** Nombre d'appels enregistres ; 0 pour les cles jamais utilisees ou anterieures a 202611160004. */
  compteurUtilisation: number;
};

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
 * Rotation atomique de la cle du site : l'ancienne cle active est revoquee et
 * la nouvelle est inseree dans la meme transaction (fonction SQL
 * `rotater_cle_api_site`). La cle en clair n'existe que dans la reponse.
 */
export async function rotaterCleApi(
  supabase: Client,
  options: { siteId: string; tenantId: string; label?: string | null },
): Promise<ResultatRotationCleApi> {
  const key = genererCleApi();
  const keyHash = hacherCleApi(key);
  const prefixe = prefixeCleApi(key);
  const label = options.label?.trim() ? options.label.trim() : null;

  const { data, error } = await supabase.rpc("rotater_cle_api_site", {
    p_site_id: options.siteId,
    p_tenant_id: options.tenantId,
    p_label: label,
    p_key_id_encrypted: prefixe,
    p_key_hash: keyHash,
  });
  if (error) {
    console.error("[mgs-api-keys] Rotation impossible.", error.message ?? error);
    return { ok: false, raison: "rotation_refusee" };
  }

  const resultat = (Array.isArray(data) ? data[0] : data) as
    | { resultat?: string; id?: string; created_at?: string }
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
 * Liste plate des cles (actives et revoquees), plus recentes d'abord.
 * Le hash n'est JAMAIS selectionne ; le prefixe public suffit a
 * reconnaitre une cle.
 */
export async function listerClesApi(
  supabase: Client,
): Promise<{ cles: CleApiListee[]; error?: string }> {
  const { data, error } = await supabase
    .from("api_keys")
    .select(
      "id,site_id,tenant_id,label,key_id_encrypted,active,last_used_at,created_at,revoked_at,last_usage_request_count,site:sites(name)",
    )
    .order("created_at", { ascending: false });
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
    siteName: extraireNomSite(ligne.site),
    compteurUtilisation: compteurLisible(ligne.last_usage_request_count),
  }));

  return { cles };
}

/**
 * Note le dernier usage d'une cle (best effort, silencieux en echec).
 *
 * Depuis 202611160004, l'appel incremente aussi le compteur
 * `last_usage_request_count`, en une seule instruction SQL atomique
 * (fonction `incrementer_compteur_cle_api`). Le compteur est informatif :
 * son echec — par exemple parce que la migration n'est pas encore appliquee —
 * est consigne au journal serveur et ne change pas le resultat renvoye,
 * qui porte sur la note d'usage elle-meme.
 *
 * Aucune route /api/v1 ne l'appelle encore : le branchement de
 * l'authentification par `mgs_api_...` dans la chaine des sites fera
 * l'objet d'une iteration dediee.
 */
export async function marquerCleApiUtilisee(
  supabase: Client,
  keyId: string,
): Promise<{ ok: boolean }> {
  const { error } = await supabase
    .from("api_keys")
    .update({ last_used_at: new Date().toISOString() })
    .eq("id", keyId)
    .eq("active", true);
  if (error) {
    console.error("[mgs-api-keys] Note d'usage impossible.", error.message ?? error);
    return { ok: false };
  }
  const { error: erreurCompteur } = await supabase.rpc("incrementer_compteur_cle_api", {
    p_key_id: keyId,
  });
  if (erreurCompteur) {
    console.error("[mgs-api-keys] Increment du compteur impossible.", erreurCompteur.message ?? erreurCompteur);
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
