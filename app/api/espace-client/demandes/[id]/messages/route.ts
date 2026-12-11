import { NextResponse } from "next/server";
import { z } from "zod";

import { MESSAGE_DEMANDE_MAX } from "@/lib/espace-client-affichage";
import { relayerEspaceClient } from "@/lib/mgs-api/espace-client";

/**
 * Corps reconstruit : seul `message` est relu, tronque aux bornes de
 * l'API (1 a 2 000 caracteres apres nettoyage). Tout autre champ du
 * corps entrant est abandonne avant le relais.
 */
const schemaMessage = z.object({
  message: z
    .string()
    .trim()
    .min(1, "Écrivez un message avant de l’envoyer.")
    .max(MESSAGE_DEMANDE_MAX, "Le message est trop long : 2 000 caractères maximum."),
});

/**
 * Reponse dans le fil d'une demande du compte connecte.
 * Garde de session, puis relais de `POST /v1/me/demandes/:id/messages` :
 * mgs reverifie la propriete de la demande sur la session (404 pour une
 * demande etrangere) et relaie ses statuts (201, 404, 409, 503) tels quels.
 */
export async function POST(
  request: Request,
  contexte: { params: Promise<{ id: string }> },
) {
  const parsed = schemaMessage.safeParse(await request.json().catch(() => null));
  if (!parsed.success) {
    return NextResponse.json(
      { error: parsed.error.issues[0]?.message ?? "Vérifiez votre message, puis réessayez." },
      { status: 400, headers: { "Cache-Control": "no-store, private" } },
    );
  }

  const { id } = await contexte.params;
  return relayerEspaceClient(request, {
    chemin: `/v1/me/demandes/${encodeURIComponent(id)}/messages`,
    method: "POST",
    corps: JSON.stringify({ message: parsed.data.message }),
  });
}
