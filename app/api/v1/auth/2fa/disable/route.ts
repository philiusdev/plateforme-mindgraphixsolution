import { NextResponse } from "next/server";

/**
 * Desactivation et etat historiques du 2FA : retires.
 *
 * Le second facteur est desormais gere par Better Auth et mgs-vps. Aucun site
 * n'appelle ces routes ; elles ne lisent plus `users_2fa` dans Supabase.
 */
function routeRetiree() {
  return NextResponse.json(
    {
      error: "La gestion historique du second facteur est retirée.",
      code: "DEUX_FACTEURS_BETTER_AUTH",
      detail:
        "Le second facteur est géré par Better Auth et mgs-vps. " +
        "Aucun état TOTP n’a été lu ni modifié ici.",
    },
    { status: 410, headers: { "Cache-Control": "no-store, private" } },
  );
}

export const POST = routeRetiree;
export const GET = routeRetiree;
