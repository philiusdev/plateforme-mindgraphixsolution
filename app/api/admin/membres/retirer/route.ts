import { NextResponse } from "next/server";
import { z } from "zod";

import { requirePlatformPermission } from "@/lib/platform-admin-auth";
import { journaliserAction } from "@/lib/admin-journal";
import { exigerReauthentification } from "@/lib/admin-step-up-http";
import { getAdminClient } from "@/lib/supabase-admin";

const entree = z.object({
  tenant_id: z.string().uuid("Espace invalide."),
  user_id: z.string().uuid("Membre invalide."),
});

function reponsePrivee(corps: unknown, status = 200) {
  return NextResponse.json(corps, {
    status,
    headers: { "Cache-Control": "no-store, private" },
  });
}

/**
 * Retirer une personne d'un espace client.
 *
 * Supprime l'appartenance dans `tenant_memberships`, jamais le compte
 * d'authentification : la personne garde ses autres espaces et pourra etre
 * invitee a nouveau. Le dernier administrateur de l'espace est protege par
 * la base (`modifier_membre_tenant`). Meme exigence de re-authentification
 * que le retrait existant (`/api/admin`, `kind: "site_admin"`) : retirer un
 * acces n'est jamais un clic banal. Le retrait est journalise sans secret.
 */
export async function POST(request: Request) {
  const authorization = await requirePlatformPermission(request, "clients.manage");
  if ("response" in authorization) return authorization.response;

  const confirmation = await exigerReauthentification(request, authorization.email);
  if (confirmation) return confirmation;

  const parsed = entree.safeParse(await request.json().catch(() => null));
  if (!parsed.success) {
    return reponsePrivee({ error: parsed.error.issues[0]?.message ?? "Retrait invalide." }, 400);
  }
  const { tenant_id, user_id } = parsed.data;

  const admin = getAdminClient();
  const { data: compte, error: erreurCompte } = await admin.auth.admin.getUserById(user_id);
  if (erreurCompte) {
    // Le journal garde l'adresse quand elle est lisible ; l'absence de compte
    // lisible n'empeche pas le retrait de l'appartenance.
    console.error("[mgs-admin-invitation] Adresse du membre retiré illisible pour le journal.", erreurCompte.message);
  }

  const { data: mutation, error } = await admin.rpc("modifier_membre_tenant", {
    p_tenant_id: tenant_id,
    p_user_id: user_id,
    p_operation: "delete",
    p_role: null,
  });
  if (error) {
    console.error("[mgs-admin-invitation] Retrait impossible.", error.message);
    return reponsePrivee({ error: "Administrateur non retiré." }, 503);
  }
  const resultatMutation = mutation as {
    outcome?: string;
    previous?: { tenant_id: string; user_id: string; role: string } | null;
  } | null;
  if (resultatMutation?.outcome === "last_admin") {
    return reponsePrivee({
      error: "Impossible de retirer le dernier administrateur de cet espace. Nommez d’abord quelqu’un d’autre.",
    }, 409);
  }
  if (resultatMutation?.outcome === "target_missing") {
    return reponsePrivee({ error: "Administrateur introuvable." }, 404);
  }
  if (resultatMutation?.outcome !== "deleted" || !resultatMutation.previous) {
    console.error("[mgs-admin-invitation] Retrait refuse par la base.", resultatMutation?.outcome);
    return reponsePrivee({ error: "Administrateur non retiré." }, 503);
  }

  await journaliserAction(admin, authorization.email, {
    action: "membre_retire",
    cible: "tenant_membership",
    cible_id: user_id,
    avant: resultatMutation.previous,
    apres: null,
    detail: { tenant_id, email: compte?.user?.email ?? null },
  });

  return reponsePrivee({ ok: true });
}

/** DELETE accepte comme equivalent : le retrait est une seule operation. */
export async function DELETE(request: Request) {
  return POST(request);
}
