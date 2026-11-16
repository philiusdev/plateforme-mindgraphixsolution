import { NextResponse } from "next/server";
import { z } from "zod";

import { journaliserAction } from "@/lib/admin-journal";
import { requirePlatformAdmin } from "@/lib/platform-admin-auth";
import { roleAutorisePermission } from "@/lib/permissions-administration";
import { getAdminClient } from "@/lib/supabase-admin";
import { revoquerCleApi } from "@/lib/api-keys";

const schemaId = z.string().uuid();
const SANS_CACHE = { "Cache-Control": "no-store, private" } as const;

/**
 * DELETE /api/v1/sites/keys/[id]
 *
 * Revoque une cle API. La ligne est conservee (audit) : active = false,
 * revoked_at renseigne. Idempotente : une cle deja revoquee repond ok avec
 * dejaRevoquee = true. Permission exigee : `billing.view` ou `sites.manage`.
 */
export async function DELETE(
  request: Request,
  contexte: { params: Promise<{ id: string }> },
) {
  const autorisation = await requirePlatformAdmin(request, "read_only");
  if ("response" in autorisation) return autorisation.response;
  if (
    !roleAutorisePermission(autorisation.role, "billing.view") &&
    !roleAutorisePermission(autorisation.role, "sites.manage")
  ) {
    return NextResponse.json(
      { error: "Droits insuffisants : cette action exige le rôle « billing.view » ou « sites.manage »." },
      { status: 403, headers: SANS_CACHE },
    );
  }

  const { id } = await contexte.params;
  const parsed = schemaId.safeParse(id);
  if (!parsed.success) {
    return NextResponse.json(
      { error: "Identifiant de clé API invalide." },
      { status: 400, headers: SANS_CACHE },
    );
  }

  const supabase = getAdminClient();
  const resultat = await revoquerCleApi(supabase, parsed.data);
  if (!resultat.ok) {
    if (resultat.raison === "cle_introuvable") {
      return NextResponse.json(
        { error: "Clé API introuvable." },
        { status: 404, headers: SANS_CACHE },
      );
    }
    return NextResponse.json(
      { error: "La révocation a échoué." },
      { status: 503, headers: SANS_CACHE },
    );
  }

  // Le journal n'annule jamais la revocation : un echec de trace reste un
  // echec de trace, pas une cle ressuscitee.
  await journaliserAction(supabase, autorisation.email, {
    action: resultat.dejaRevoquee ? "cle_api_deja_revoquee" : "cle_api_revoquee",
    cible: "api_keys",
    cible_id: parsed.data,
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
    { headers: SANS_CACHE },
  );
}
