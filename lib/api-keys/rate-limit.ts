// Rate limiting par cle API.
// Different du rate limiting par site (gere dans site-auth).
// Aucun stockage de compteur n'existe : tout refus est explicite, le
// premier parametre historique est conserve sans etre lu.

export type RateLimitResult = {
  allowed: boolean;
  remaining: number;
  resetAt: number;
  limit: number;
};

/**
 * Verifie et enregistre une requete dans les limites par cle API.
 * Par defaut : 100 requetes par heure par cle API.
 */
export async function checkApiKeyRateLimit(
  _client: unknown,
  _apiKeyId: string,
  options: { maxCalls?: number; windowMinutes?: number } = {}
): Promise<RateLimitResult> {
  const maxCalls = options.maxCalls ?? 100;
  const windowMinutes = options.windowMinutes ?? 60;
  const windowMs = windowMinutes * 60 * 1000;
  const now = Date.now();

  // Aucun stockage de compteur n'existe encore : refuser est le seul defaut
  // sur. Une limite qui accepte tout ne protege rien.
  void _client;
  void _apiKeyId;
  return {
    allowed: false,
    remaining: 0,
    resetAt: now + windowMs,
    limit: maxCalls,
  };
}

/**
 * Enregistre un appel effectue avec une cle API.
 */
export async function recordApiKeyCall(
  _client: unknown,
  _apiKeyId: string
): Promise<void> {
  // Enregistrement en base a implementer : aucun effet de bord tant qu'il n'existe pas.
  void _client;
  void _apiKeyId;
}
