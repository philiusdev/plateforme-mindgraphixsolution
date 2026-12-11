import { NextResponse } from "next/server";

/**
 * Notifications de paiement des prestataires.
 *
 * Aucun prestataire n'est configure et `mgs-vps` n'expose pas de webhook
 * signe pour les encaissements d'agence : la console ne peut donc ni verifier
 * une notification ni solder une facture. Plutot que de laisser croire a un
 * encaissement, la route refuse explicitement.
 *
 * Aucun site n'appelle ce webhook ; le reglement se fait aupres de l'agence.
 * Les paiements historiques restent consultables via `GET /api/v1/billing`.
 */
export async function POST() {
  return NextResponse.json(
    {
      error: "Aucune notification de paiement n’est traitée par cette console.",
      code: "NOTIFICATION_PAIEMENT_NON_PORTEE",
      detail:
        "Aucun prestataire de paiement n’est configuré et mgs-vps n’expose pas de webhook signé pour les factures d’agence. " +
        "Aucune facture n’a été marquée payée.",
    },
    { status: 503, headers: { "Cache-Control": "no-store, private" } },
  );
}
