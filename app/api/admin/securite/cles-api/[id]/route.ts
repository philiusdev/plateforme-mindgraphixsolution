import { NextResponse } from "next/server";
import { z } from "zod";

import { journaliserAction } from "@/lib/admin-journal";
import { revoquerCleApi } from "@/lib/api-keys";
import { requirePlatformAdmin } from "@/lib/platform-admin-auth";
import { getAdminClient } from "@/lib/supabase-admin";

const ENTETES = { "Cache-Control": "no-store, private" } as const;
const TAILLE_CORPS_MAX = 4 * 1024;
const schemaId = z.string().uuid();
const schemaCorps = z.object({ confirmer: z.literal(true) }).strict();

function reponse(message: string, status: number, extra?: Record<string, unknown>) {
  return NextResponse.json({ error: message, ...extra }, { status, headers: ENTETES });
}

/**
 * DELETE /api/admin/securite/cles-api/[id]
 *
 * Revoque une cle API depuis la console (owner et administrateur). Idempotente :
 * une cle deja revoquee repond 200 avec `dejaRevoquee: true`, la ligne conservee
 * pour l'audit. Exige `{ confirmer: true }` dans le corps. La revocation est
 * journalisee (`cle_api_revoquee` / `cle_api_deja_revoquee`) ; un echec de
 * journalisation n'annule jamais la revocation. Aucune valeur de secret n'est
 * ni lue ni renvoyee.
 */
export async function DELETE(
  request: Request,
  contexte: { params: Promise<{ id: string }> },
) {
  const autorisation = await requirePlatformAdmin(request, "administrator");
  if ("response" in autorisation) {
    autorisation.response.headers.set("cache-control", "no-store, private");
    return autorisation.response;
  }

  const { id } = await contexte.params;
  const parsedId = schemaId.safeParse(id);
  if (!parsedId.success) {
    return reponse("Identifiant de clé API invalide.", 400);
  }

  let brut: string;
  try {
    brut = await request.text();
  } catch {
    return reponse("La requête est illisible.", 400);
  }
  if (brut.length > TAILLE_CORPS_MAX) {
    return reponse("La requête dépasse la taille maximale autorisée.", 413);
  }
  let json: unknown;
  try {
    json = brut ? JSON.parse(brut) : null;
  } catch {
    return reponse("Le corps JSON est invalide.", 400);
  }
  const corps = schemaCorps.safeParse(json);
  if (!corps.success) {
    return reponse("Confirmation requise. Envoyez { confirmer: true } pour révoquer la clé.", 400);
  }

  let admin: ReturnType<typeof getAdminClient>;
  try {
    admin = getAdminClient();
  } catch {
    return reponse("Le centre de sécurité n’est pas configuré sur ce déploiement.", 503, { code: "REVOCATION_NON_CONFIGURABLE" });
  }

  const resultat = await revoquerCleApi(admin, parsedId.data);
  if (!resultat.ok) {
    if (resultat.raison === "cle_introuvable") {
      return reponse("Clé API introuvable.", 404, { code: "CLE_API_INTROUVABLE" });
    }
    return reponse("La révocation a échoué.", 503);
  }

  // Le journal n'annule jamais la revocation : un echec de trace reste un
  // echec de trace, pas une cle ressuscitee.
  await journaliserAction(admin, autorisation.email, {
    action: resultat.dejaRevoquee ? "cle_api_deja_revoquee" : "cle_api_revoquee",
    cible: "api_keys",
    cible_id: parsedId.data,
    avant: resultat.avant,
    apres: { active: false },
    detail: null,
  });

  return NextResponse.json(
    {
      ok: true,
      dejaRevoquee: resultat.dejaRevoquee,
      message: resultat.dejaRevoquee ? "Clé API déjà révoquée." : "Clé API révoquée.",
    },
    { headers: ENTETES },
  );
}
