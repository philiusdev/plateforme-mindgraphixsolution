import { NextResponse } from "next/server";

/**
 * Depot d'une preuve de paiement pour une facture d'agence.
 *
 * `mgs-vps` ne dispose pas encore d'une route de site pour deposer une preuve
 * sur une facture d'agence : les routes `payment-proofs` existantes concernent
 * les commandes de boutique, pas la facturation de l'agence. La console ne
 * peut donc ni stocker le fichier ni creer la preuve sans revenir a Supabase.
 *
 * Le reglement manuel reste possible aupres de l'agence ; la route refuse
 * explicitement au lieu d'accepter un fichier qu'elle ne saurait pas traiter.
 */
export async function POST() {
  return NextResponse.json(
    {
      error: "Le dépôt de preuves de paiement n’est pas disponible sur cette console.",
      code: "PREUVE_PAIEMENT_NON_PORTEE",
      detail:
        "mgs-vps n’expose pas encore de dépôt de preuve pour les factures d’agence. " +
        "Réglez auprès de l’agence : aucun fichier n’a été enregistré et aucune facture n’a été marquée payée.",
    },
    { status: 503, headers: { "Cache-Control": "no-store, private" } },
  );
}
