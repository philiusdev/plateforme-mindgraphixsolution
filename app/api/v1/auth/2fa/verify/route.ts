import { NextResponse } from "next/server";

/**
 * Verification historique du 2FA : retiree.
 *
 * Better Auth verifie le code TOTP et les codes de secours ; mgs-vps applique
 * la limite de tentatives. La console ne reimplemente plus ce controle et ne
 * lit plus `users_2fa`.
 */
export async function POST() {
  return NextResponse.json(
    {
      error: "La vérification historique du second facteur est retirée.",
      code: "DEUX_FACTEURS_BETTER_AUTH",
      detail:
        "Le code est vérifié par Better Auth via /api/auth/two-factor/verify-totp " +
        "(ou verify-backup-code). Aucun code n’a été contrôlé ici.",
    },
    { status: 410, headers: { "Cache-Control": "no-store, private" } },
  );
}
