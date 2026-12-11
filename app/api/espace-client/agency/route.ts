import { relayerEspaceClient } from "@/lib/mgs-api/espace-client";

/**
 * Espace agence du compte connecte (abonnement, prestations).
 * Garde de session puis relais tel quel de `GET /v1/me/agency` :
 * sans espace agence rattache, mgs repond 403 explicite et l'ecran
 * masque la section au lieu d'inventer un abonnement.
 */
export async function GET(request: Request) {
  return relayerEspaceClient(request, { chemin: "/v1/me/agency" });
}
