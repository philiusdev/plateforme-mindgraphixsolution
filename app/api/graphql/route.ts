import { NextResponse } from "next/server";

/**
 * Endpoint GraphQL historique : retire.
 *
 * Aucun site client ne l'appelle et `mgs-vps` n'expose pas de schema GraphQL :
 * les contrats REST `/api/v1/*` sont la seule source. Le laisser branche
 * obligerait a lire Supabase (`agency-service-couche`) en contournant mgs.
 *
 * On repond `410 Gone` avec le remplacement REST, jamais une erreur opaque ni
 * un faux resultat vide.
 */
export async function POST() {
  return NextResponse.json(
    {
      error: "L’API GraphQL est retirée.",
      code: "GRAPHIQL_RETIRE",
      detail:
        "Les contrats REST /api/v1/* portés par mgs-vps sont la seule source. " +
        "Aucune requête GraphQL n’a été exécutée.",
    },
    { status: 410, headers: { "Cache-Control": "no-store, private" } },
  );
}
