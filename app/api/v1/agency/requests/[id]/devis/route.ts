import { NextResponse } from "next/server";

/**
 * Lecture client du devis d'une demande : retiree.
 *
 * `mgs-vps` ne porte pas de lecture de devis cote site : les sites lisent le
 * devis dans la demande (`GET /api/v1/agency/requests`) et y repondent par
 * `POST /api/v1/agency/requests/[id]/reponse`. Aucun site n'appelle cette
 * route ; elle ne doit donc plus lire `agency_quotes` dans Supabase.
 */
export async function GET() {
  return NextResponse.json(
    {
      error: "La lecture séparée du devis est retirée.",
      code: "DEVIS_CLIENT_RETIRE",
      detail:
        "Le devis est désormais lu dans la demande renvoyée par GET /api/v1/agency/requests. " +
        "La réponse du client passe par POST /api/v1/agency/requests/[id]/reponse.",
    },
    { status: 410, headers: { "Cache-Control": "no-store, private" } },
  );
}
