import { relayerEspaceClient } from "@/lib/mgs-api/espace-client";

/**
 * Detail d'une demande du compte connecte.
 * Garde de session puis relais de `GET /v1/me/demandes/:id` :
 * une demande d'un autre compte repond 404 cote mgs, comme une
 * demande inconnue — le relais conserve ce statut tel quel.
 */
export async function GET(
  request: Request,
  contexte: { params: Promise<{ id: string }> },
) {
  const { id } = await contexte.params;
  return relayerEspaceClient(request, {
    chemin: `/v1/me/demandes/${encodeURIComponent(id)}`,
  });
}
