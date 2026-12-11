import { NextResponse } from "next/server";

/**
 * Activation historique du 2FA : retiree.
 *
 * Le second facteur de la console est porte par Better Auth (`/api/auth/*`) et
 * verifie par mgs-vps a chaque connexion. Cette route Supabase n'est plus le
 * chemin de connexion et aucune interface ne l'appelle.
 */
export async function POST() {
  return NextResponse.json(
    {
      error: "L’activation historique du second facteur est retirée.",
      code: "DEUX_FACTEURS_BETTER_AUTH",
      detail:
        "Le second facteur est géré par Better Auth via /api/auth/two-factor/enable. " +
        "Aucun secret TOTP n’a été créé.",
    },
    { status: 410, headers: { "Cache-Control": "no-store, private" } },
  );
}
