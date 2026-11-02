import { NextResponse } from "next/server";
import { z } from "zod";

import { journaliserAction } from "@/lib/admin-journal";
import { exigerReauthentification } from "@/lib/admin-step-up-http";
import { requirePlatformPermission } from "@/lib/platform-admin-auth";
import { getAdminClient } from "@/lib/supabase-admin";

const schema = z.object({
  lead_id: z.string().uuid(),
  tenant_id: z.string().uuid(),
});

export async function POST(request: Request) {
  const authorization = await requirePlatformPermission(request, "agency.manage");
  if ("response" in authorization) return authorization.response;
  const reauthentification = await exigerReauthentification(request, authorization.email);
  if (reauthentification) return reauthentification;

  const parsed = schema.safeParse(await request.json().catch(() => null));
  if (!parsed.success) {
    return NextResponse.json({ error: "Demande de transfert invalide." }, { status: 400 });
  }

  const supabase = getAdminClient();
  const { data, error } = await supabase.rpc("transferer_lead_vers_agence", {
    p_lead_id: parsed.data.lead_id,
    p_tenant_id: parsed.data.tenant_id,
    p_acteur: authorization.email,
  });
  if (error) {
    console.error("[mgs-admin] Transfert de demande vitrine impossible.", error.message);
    if (error.code === "P0002") {
      return NextResponse.json({ error: "La demande vitrine n’existe plus." }, { status: 404 });
    }
    if (error.code === "23514") {
      return NextResponse.json({ error: "L’espace choisi est introuvable ou inactif." }, { status: 409 });
    }
    return NextResponse.json({ error: "La demande n’a pas pu être transférée à l’agence." }, { status: 503 });
  }

  const resultat = z.object({
    request_id: z.string().uuid(),
    deja_transferee: z.boolean(),
  }).safeParse(data);
  if (!resultat.success) {
    console.error("[mgs-admin] Réponse de transfert illisible.", resultat.error.issues);
    return NextResponse.json({ error: "Le transfert a renvoyé une réponse illisible." }, { status: 503 });
  }

  if (!resultat.data.deja_transferee) {
    await journaliserAction(supabase, authorization.email, {
      action: "demande_vitrine_transferee",
      cible: "lead",
      cible_id: parsed.data.lead_id,
      avant: null,
      apres: { statut: "transfere_agence", agency_request_id: resultat.data.request_id },
      detail: { tenant_id: parsed.data.tenant_id },
    });
  }

  return NextResponse.json({
    ok: true,
    request_id: resultat.data.request_id,
    deja_transferee: resultat.data.deja_transferee,
  });
}
