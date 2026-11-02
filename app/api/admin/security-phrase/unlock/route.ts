import { NextResponse } from "next/server";
import { z } from "zod";

import { journaliserAction } from "@/lib/admin-journal";
import { exigerReauthentification } from "@/lib/admin-step-up-http";
import { requirePlatformPermission } from "@/lib/platform-admin-auth";
import { getAdminClient } from "@/lib/supabase-admin";

const schema = z.object({
  email: z.string().trim().toLowerCase().email().max(254),
});

export async function POST(request: Request) {
  const autorisation = await requirePlatformPermission(request, "platform_admins.manage");
  if ("response" in autorisation) return autorisation.response;

  const reauthentification = await exigerReauthentification(request, autorisation.email);
  if (reauthentification) return reauthentification;

  const corps = schema.safeParse(await request.json().catch(() => null));
  if (!corps.success) {
    return NextResponse.json({ error: "Adresse administrateur invalide." }, { status: 400 });
  }
  if (corps.data.email === autorisation.email) {
    return NextResponse.json(
      { error: "Un autre administrateur doit débloquer votre compte." },
      { status: 409 },
    );
  }

  const admin = getAdminClient();
  const { data: debloque, error } = await admin.rpc("deverrouiller_compte_admin", {
    p_email: corps.data.email,
    p_acteur_email: autorisation.email,
  });
  if (error) {
    if (error.code === "42501") {
      return NextResponse.json({ error: "Déblocage refusé : un autre administrateur est requis." }, { status: 403 });
    }
    console.error("[mgs-admin-security] Déblocage du compte impossible.", error.code);
    return NextResponse.json(
      { error: "Le compte n’a pas pu être débloqué." },
      { status: 503, headers: { "cache-control": "no-store, private" } },
    );
  }
  if (debloque !== true) {
    return NextResponse.json(
      { error: "Ce compte n’est pas verrouillé ou n’est plus inscrit." },
      { status: 409 },
    );
  }

  await journaliserAction(admin, autorisation.email, {
    action: "compte_administrateur_deverrouille",
    cible: "platform_admins",
    cible_id: corps.data.email,
    apres: { acces_retabli: true },
  });

  return NextResponse.json({ ok: true }, {
    headers: { "cache-control": "no-store, private" },
  });
}
