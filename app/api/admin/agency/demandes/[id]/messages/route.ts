import { NextRequest, NextResponse } from "next/server";
import { creerClientServeur } from "@/lib/supabase/server";
import { z } from "zod";

const schema = z.object({
  contenu: z
    .string()
    .trim()
    .min(1, "Le message ne peut pas être vide")
    .max(2000, "Le message est trop long"),
});

function jsonErreur(message: string, status: number) {
  return NextResponse.json({ error: message }, { status });
}

export async function GET(_req: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const supabase = await creerClientServeur();
  const { data, error } = await supabase
    .from("agency_request_messages")
    .select("id,auteur,contenu,lu,created_at,updated_at")
    .eq("request_id", id)
    .order("created_at", { ascending: true });

  if (error) {
    return jsonErreur("Impossible de lire les messages.", 503);
  }
  return NextResponse.json({ messages: data ?? [] });
}

export async function POST(req: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const body = await req.json().catch(() => ({}));
  const parsed = schema.safeParse(body);
  if (!parsed.success) {
    return jsonErreur(parsed.error.issues[0]?.message ?? "Données invalides.", 422);
  }

  const supabase = await creerClientServeur();
  const { data: demande, error: dErr } = await supabase
    .from("agency_requests")
    .select("id,tenant_id,site_id")
    .eq("id", id)
    .maybeSingle();
  if (dErr || !demande) {
    return jsonErreur("Demande introuvable.", 404);
  }

  const { data, error } = await supabase
    .from("agency_request_messages")
    .insert({
      request_id: id,
      tenant_id: demande.tenant_id,
      site_id: demande.site_id,
      auteur: "agent",
      contenu: parsed.data.contenu,
      lu: false,
    })
    .select("id,auteur,contenu,lu,created_at")
    .single();

  if (error || !data) {
    return jsonErreur("L'envoi du message a échoué.", 503);
  }

  await supabase.from("agency_request_events").insert({
    request_id: id,
    tenant_id: demande.tenant_id,
    site_id: demande.site_id,
    event_type: "message",
    message: "[Agent] message envoyé",
  });

  return NextResponse.json({ message: data }, { status: 201 });
}
