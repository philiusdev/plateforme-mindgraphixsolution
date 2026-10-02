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

export async function GET(req: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const authHeader = req.headers.get("authorization");
  const token = authHeader?.startsWith("Bearer ") ? authHeader.substring(7) : null;

  const supabase = await creerClientServeur();
  let tenantId: string | null = null;
  let siteId: string | null = null;

  if (token) {
    const { data: authData } = await supabase.auth.getUser(token);
    const userId = authData.user?.id;
    if (userId) {
      const { data: membre } = await supabase
        .from("membres")
        .select("tenant_id,site_id")
        .eq("user_id", userId)
        .eq("actif", true)
        .maybeSingle();
      if (membre) {
        tenantId = membre.tenant_id;
        siteId = membre.site_id;
      }
    }
  }

  let query = supabase
    .from("agency_request_messages")
    .select("id,auteur,contenu,lu,created_at,updated_at")
    .eq("request_id", id)
    .order("created_at", { ascending: true });

  if (tenantId && siteId) {
    query = query.eq("tenant_id", tenantId).eq("site_id", siteId);
  }

  const { data, error } = await query;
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

  const authHeader = req.headers.get("authorization");
  const token = authHeader?.startsWith("Bearer ") ? authHeader.substring(7) : null;
  const supabase = await creerClientServeur();

  let tenantId: string | null = null;
  let siteId: string | null = null;
  if (token) {
    const { data: authData } = await supabase.auth.getUser(token);
    const userId = authData.user?.id;
    if (userId) {
      const { data: membre } = await supabase
        .from("membres")
        .select("tenant_id,site_id")
        .eq("user_id", userId)
        .eq("actif", true)
        .maybeSingle();
      if (membre) {
        tenantId = membre.tenant_id;
        siteId = membre.site_id;
      }
    }
  }

  const { data: demande, error: dErr } = await supabase
    .from("agency_requests")
    .select("id,tenant_id,site_id")
    .eq("id", id)
    .maybeSingle();
  if (dErr || !demande) {
    return jsonErreur("Demande introuvable.", 404);
  }

  if (tenantId && siteId && (tenantId !== demande.tenant_id || siteId !== demande.site_id)) {
    return jsonErreur("Accès non autorisé à cette demande.", 403);
  }

  const { data, error } = await supabase
    .from("agency_request_messages")
    .insert({
      request_id: id,
      tenant_id: demande.tenant_id,
      site_id: demande.site_id,
      auteur: "client",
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
    message: "[Client] message envoyé",
  });

  return NextResponse.json({ message: data }, { status: 201 });
}
