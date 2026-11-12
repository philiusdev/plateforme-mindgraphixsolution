// Middleware d'authentification par clé API.
// Protège les routes API publiques pour les développeurs tiers.

import { NextResponse } from "next/server";
import { verifyCléApi } from "@/lib/api-keys/manager";
import { getAdminClient } from "@/lib/supabase-admin";

export type ApiKeyAuthContext = {
  apiKeyId: string;
  siteId: string;
  permissions: string[];
};

/**
 * Vérifie une clé API dans les en-têtes de la requête.
 * Accepte : X-API-Key ou Authorization: Bearer <api_key>
 *
 * Fail-closed : l'accès n'est accordé que si la vérification renvoie une
 * identité (clé/site/permissions) explicite. Aucun contexte factice n'est
 * fabriqué, pour éviter qu'une route protégée n'agisse sans site ni clé réels.
 */
export async function authenticateApiKey(
  request: Request
): Promise<{ ok: true; contexte: ApiKeyAuthContext } | { ok: false; status: number; error: string }> {
  const apiKey =
    request.headers.get("x-api-key") ||
    request.headers.get("authorization")?.replace(/^Bearer\s+/i, "");

  if (!apiKey || apiKey.length < 16 || apiKey.length > 512) {
    return { ok: false, status: 401, error: "Clé API manquante ou invalide." };
  }

  const supabase = getAdminClient();
  const verification = await verifyCléApi(supabase, apiKey);

  if (!verification.ok) {
    return { ok: false, status: 401, error: verification.error ?? "Clé API invalide ou révoquée." };
  }

  // La vérification actuelle ne fournit pas d'identité explicite (clé/site/permissions).
  // Fail-closed : aucune route ne doit agir sans contexte d'authentification réel.
  return { ok: false, status: 503, error: "La vérification de la clé API est indisponible." };
}

/**
 * Middleware wrapper pour protéger une route avec authentification par clé API.
 */
export function withApiKeyAuth(
  handler: (request: Request, contexte: ApiKeyAuthContext) => Promise<NextResponse>
) {
  return async (request: Request) => {
    const auth = await authenticateApiKey(request);
    if (!auth.ok) {
      return NextResponse.json({ error: auth.error }, { status: auth.status });
    }
    return handler(request, auth.contexte);
  };
}
