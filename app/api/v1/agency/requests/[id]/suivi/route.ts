import { NextResponse } from "next/server";

/**
 * Suivi temps reel d'une demande (SSE) : retire.
 *
 * `mgs-vps` ne fournit pas de flux SSE pour les demandes d'agence. Les sites
 * lisent l'etat courant par `GET /api/v1/agency/requests` et les messages par
 * `GET /api/v1/agency/requests/[id]/messages`. Aucun site n'appelle ce flux ;
 * la console ne doit plus interroger `agency_request_events` dans Supabase.
 */
export async function GET() {
  return NextResponse.json(
    {
      error: "Le suivi temps réel des demandes est retiré.",
      code: "SUIVI_TEMPS_REEL_RETIRE",
      detail:
        "mgs-vps n’expose pas de flux SSE pour les demandes. " +
        "Lisez GET /api/v1/agency/requests et GET /api/v1/agency/requests/[id]/messages.",
    },
    { status: 410, headers: { "Cache-Control": "no-store, private" } },
  );
}
