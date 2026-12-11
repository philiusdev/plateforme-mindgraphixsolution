import { relayerEspaceClient } from "@/lib/mgs-api/espace-client";

/**
 * Espaces et sites lies au compte connecte.
 * Garde de session puis relais tel quel de `GET /v1/me/sites` :
 * le perimetre est celui de la session relue cote mgs, jamais un
 * parametre du navigateur.
 */
export async function GET(request: Request) {
  return relayerEspaceClient(request, { chemin: "/v1/me/sites" });
}
