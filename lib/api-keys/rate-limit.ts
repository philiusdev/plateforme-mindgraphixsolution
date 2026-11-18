// Rate limiting par clé API.
// Différent du rate limiting par site (géré dans site-auth).

import type { SupabaseClient } from "@supabase/supabase-js";

export type RateLimitResult = {
  allowed: boolean;
  remaining: number;
  resetAt: number;
  limit: number;
};

/**
 * Vérifie et enregistre une requête dans les limites par clé API.
 * Par défaut : 100 requêtes par heure par clé API.
 */
export async function checkApiKeyRateLimit(
  supabase: SupabaseClient,
  apiKeyId: string,
  options: { maxCalls?: number; windowMinutes?: number } = {}
): Promise<RateLimitResult> {
  const maxCalls = options.maxCalls ?? 100;
  const windowMinutes = options.windowMinutes ?? 60;
  const windowMs = windowMinutes * 60 * 1000;
  const now = Date.now();
  const windowStart = now - windowMs;

  // Aucun stockage de compteur n'existe encore : refuser est le seul defaut
  // sur. Une limite qui accepte tout ne protege rien.
  void supabase;
  void apiKeyId;
  void windowStart;
  return {
    allowed: false,
    remaining: 0,
    resetAt: now + windowMs,
    limit: maxCalls,
  };
}

/**
 * Enregistre un appel effectué avec une clé API.
 */
export async function recordApiKeyCall(
  _supabase: SupabaseClient,
  apiKeyId: string
): Promise<void> {
  // Enregistrement en base à implémenter : aucun effet de bord tant qu'il n'existe pas.
  void _supabase;
  void apiKeyId;
}
