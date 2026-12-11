import { NextResponse } from "next/server";
import { z } from "zod";

import { relayerEspaceClient } from "@/lib/mgs-api/espace-client";

/** Liste des demarches du compte connecte (`GET /v1/me/demandes`). */
export async function GET(request: Request) {
  return relayerEspaceClient(request, { chemin: "/v1/me/demandes" });
}

/**
 * Corps reconstruit champ par champ : seuls les champs metier du schema
 * session de mgs (`objet`, `description`, `service_id`,
 * `requester_phone`) sont transmis. Le demandeur (nom, adresse,
 * identifiant) est lu par mgs dans la session, jamais dans ce corps.
 */
const schemaCreation = z.object({
  objet: z.string().trim().min(3).max(160),
  description: z.string().trim().min(10).max(4000).optional(),
  service_id: z.string().trim().uuid().optional(),
  requester_phone: z.string().trim().max(24).optional(),
});

/**
 * Creation d'une demande depuis la session.
 *
 * L'endpoint session existe cote mgs (`POST /v1/me/agency/requests`) :
 * il resout l'espace agence depuis les appartenances du compte et
 * refuse 403 sans espace. Le relais garde la session avant tout envoi,
 * puis relaie corps et statut tels quels (201 creee, 400 saisie, 404
 * prestation inconnue, 409 prestation retiree).
 */
export async function POST(request: Request) {
  const parsed = schemaCreation.safeParse(await request.json().catch(() => null));
  if (!parsed.success) {
    return NextResponse.json(
      { error: "Vérifiez les informations saisies, puis réessayez." },
      { status: 400, headers: { "Cache-Control": "no-store, private" } },
    );
  }

  const corps: Record<string, string> = { objet: parsed.data.objet };
  if (parsed.data.description) corps.description = parsed.data.description;
  if (parsed.data.service_id) corps.service_id = parsed.data.service_id;
  if (parsed.data.requester_phone) corps.requester_phone = parsed.data.requester_phone;

  return relayerEspaceClient(request, {
    chemin: "/v1/me/agency/requests",
    method: "POST",
    corps: JSON.stringify(corps),
  });
}
