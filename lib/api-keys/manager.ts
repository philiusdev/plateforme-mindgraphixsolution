/**
 * Ancien gestionnaire de cles cote sites, jamais relie a une table :
 * toutes ses fonctions restent fail-closed, sans aucun client de base.
 * Le premier parametre historique est conserve (`unknown`, jamais lu)
 * pour ne pas casser les appelants encore en place.
 */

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
  _client: unknown,
  _key: string
): Promise<{ ok: boolean; error?: string }> {
  void _client;
  void _key;
  return { ok: false, error: GESTION_CLES_INDISPONIBLE };
}

export async function createCléApi(
  _client: unknown,
  _name: string
): Promise<{ ok: boolean; key: string; error?: string }> {
  void _client;
  void _name;
  return { ok: false, key: "", error: GESTION_CLES_INDISPONIBLE };
}

export async function revokeCléApi(
  _client: unknown,
  _keyId: string
): Promise<{ ok: boolean; error?: string }> {
  void _client;
  void _keyId;
  return { ok: false, error: GESTION_CLES_INDISPONIBLE };
}

export function verifyRateLimite(
  _client: unknown,
  _keyId: string
): Promise<{ allowed: boolean; remaining: number }> {
  void _client;
  void _keyId;
  return Promise.resolve({ allowed: false, remaining: 0 });
}

export function registerAppelCléApi(
  _client: unknown,
  _keyId: string
): Promise<{ ok: boolean }> {
  void _client;
  void _keyId;
  return Promise.resolve({ ok: false });
}

export async function listCléApi(
  _client: unknown,
  _siteId: string
): Promise<{ clauses: { id: string; name: string; status: string }[]; error?: string }> {
  void _client;
  void _siteId;
  return { clauses: [], error: GESTION_CLES_INDISPONIBLE };
}
