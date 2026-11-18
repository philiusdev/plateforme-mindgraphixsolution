import { NextResponse } from "next/server";
import { z } from "zod";

import { authenticateSite } from "@/lib/site-auth";

const UUID = z.string().uuid("Identifiant de demande invalide.");
const schemaMessage = z.object({
  contenu: z.string().trim().min(1, "Le message ne peut pas être vide.").max(2000, "Le message est trop long."),
});

type Contexte = { params: Promise<{ id: string }> };

async function contexteDemande(request: Request, contexte: Contexte) {
  const auth = await authenticateSite(request);
  if ("error" in auth) {
    return { reponse: NextResponse.json({ error: auth.error }, { status: auth.status }) } as const;
  }

  const { id } = await contexte.params;
  if (!UUID.safeParse(id).success) {
    return { reponse: NextResponse.json({ error: "Identifiant de demande invalide." }, { status: 400 }) } as const;
  }

  const { data: demande, error } = await auth.supabase
    .from("agency_requests")
    .select("id")
    .eq("id", id)
    .eq("tenant_id", auth.tenantId)
    .eq("site_id", auth.siteId)
    .maybeSingle();
  if (error) {
    console.error("[mgs-api] Portée de la demande illisible.", error.message);
    return { reponse: NextResponse.json({ error: "Les messages sont momentanément indisponibles." }, { status: 503 }) } as const;
  }
  if (!demande) {
    return { reponse: NextResponse.json({ error: "Demande introuvable." }, { status: 404 }) } as const;
  }

  return { supabase: auth.supabase, id, tenantId: auth.tenantId, siteId: auth.siteId } as const;
}

export async function GET(request: Request, contexte: Contexte) {
  const acces = await contexteDemande(request, contexte);
  if ("reponse" in acces) return acces.reponse;

  const { data, error } = await acces.supabase
    .from("agency_request_messages")
    .select("id,auteur,contenu,lu,created_at,updated_at")
    .eq("request_id", acces.id)
    .eq("tenant_id", acces.tenantId)
    .eq("site_id", acces.siteId)
    .order("created_at", { ascending: true });
  if (error) {
    console.error("[mgs-api] Messages de la demande illisibles.", error.message);
    return NextResponse.json({ error: "Impossible de lire les messages." }, { status: 503 });
  }

  const messages = data ?? [];
  const idsNonLus = messages.filter((message) => message.auteur === "agent" && !message.lu).map((message) => message.id);
  const idsNonLusEnsemble = new Set(idsNonLus);
  if (idsNonLus.length > 0) {
    const { error: erreurLecture } = await acces.supabase
      .from("agency_request_messages")
      .update({ lu: true })
      .in("id", idsNonLus)
      .eq("request_id", acces.id)
      .eq("tenant_id", acces.tenantId)
      .eq("site_id", acces.siteId);
    if (erreurLecture) {
      console.error("[mgs-api] Statut de lecture des messages non enregistré.", erreurLecture.message);
      return NextResponse.json({ error: "Les messages ont été lus, mais leur statut n’a pas pu être enregistré." }, { status: 503 });
    }
    for (const message of messages) {
      if (idsNonLusEnsemble.has(message.id)) message.lu = true;
    }
  }

  return NextResponse.json({ messages }, { headers: { "Cache-Control": "no-store, private" } });
}

export async function POST(request: Request, contexte: Contexte) {
  const acces = await contexteDemande(request, contexte);
  if ("reponse" in acces) return acces.reponse;

  const parsed = schemaMessage.safeParse(await request.json().catch(() => null));
  if (!parsed.success) {
    return NextResponse.json({ error: parsed.error.issues[0]?.message ?? "Message invalide." }, { status: 422 });
  }

  const { data, error } = await acces.supabase.rpc("agency_request_message_send", {
    p_request_id: acces.id,
    p_tenant_id: acces.tenantId,
    p_site_id: acces.siteId,
    p_auteur: "client",
    p_contenu: parsed.data.contenu,
  });
  const message = Array.isArray(data) ? data[0] : null;
  if (error || !message) {
    console.error("[mgs-api] Envoi du message impossible.", error?.message);
    return NextResponse.json({ error: "L’envoi du message a échoué." }, { status: 503 });
  }

  return NextResponse.json(
    { message, suivi_indisponible: false },
    { status: 201, headers: { "Cache-Control": "no-store, private" } },
  );
}
