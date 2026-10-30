import { SupabaseClient } from "@supabase/supabase-js";

export type ApiKeyStatus = "active" | "revoked" | "expired";

export type RateLimitConfig = {
  maxCalls: number;
  windowMinutes: number;
};

const GESTION_CLES_INDISPONIBLE =
  "La gestion des cles API n'est pas configuree sur cette plateforme.";

/**
 * Verification fail-closed tant que le stockage des cles n'existe pas.
 *
 * Une cle inconnue ne doit jamais etre acceptee : renvoyer `ok` ici ferait
 * passer n'importe quelle chaine d'au moins seize caracteres pour un secret.
 */
export async function verifyCléApi(
  supabase: SupabaseClient,
  key: string
): Promise<{ ok: boolean; error?: string }> {
  void supabase;
  void key;
  return { ok: false, error: GESTION_CLES_INDISPONIBLE };
}

export async function createCléApi(
  supabase: SupabaseClient,
  name: string
): Promise<{ ok: boolean; key: string; error?: string }> {
  void supabase;
  void name;
  return { ok: false, key: "", error: GESTION_CLES_INDISPONIBLE };
}

export async function revokeCléApi(
  supabase: SupabaseClient,
  keyId: string
): Promise<{ ok: boolean; error?: string }> {
  void supabase;
  void keyId;
  return { ok: false, error: GESTION_CLES_INDISPONIBLE };
}

export function verifyRateLimite(
  supabase: SupabaseClient,
  keyId: string
): Promise<{ allowed: boolean; remaining: number }> {
  void supabase;
  void keyId;
  return Promise.resolve({ allowed: false, remaining: 0 });
}

export function registerAppelCléApi(
  supabase: SupabaseClient,
  keyId: string
): Promise<{ ok: boolean }> {
  void supabase;
  void keyId;
  return Promise.resolve({ ok: false });
}

export async function listCléApi(
  supabase: SupabaseClient,
  siteId: string
): Promise<{ clauses: { id: string; name: string; status: string }[]; error?: string }> {
  void supabase;
  void siteId;
  return { clauses: [], error: GESTION_CLES_INDISPONIBLE };
}