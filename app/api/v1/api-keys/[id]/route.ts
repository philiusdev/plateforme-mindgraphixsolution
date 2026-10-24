import { NextResponse } from "next/server";
import { z } from "zod";

import { authenticateSite } from "@/lib/site-auth";
import { revokeCléApi } from "@/lib/api-keys/manager";

const schemaRevoquer = z.object({
  confirmer: z.literal(true, "Confirmation requise pour révoquer la clé."),
});

/** GET /api/v1/api-keys/[id] - Détail d'une clé API */
export async function GET(
  request: Request,
  contexte: { params: Promise<{ id: string }> }
) {
  try {
    const auth = await authenticateSite(request);
    if ("error" in auth) return NextResponse.json({ error: auth.error }, { status: auth.status });

    const { id } = await contexte.params;
    const { supabase, siteId } = auth;

    const { data, error } = await supabase
      .from("api_keys")
      .select("*")
      .eq("id", id)
      .eq("site_id", siteId)
      .maybeSingle();

    if (error || !data) {
      return NextResponse.json({ error: "Clé API introuvable." }, { status: 404 });
    }

    return NextResponse.json({
      id: data.id,
      name: data.name,
      status: data.status,
      createdAt: data.created_at,
      expiresAt: data.expires_at,
      metadata: data.metadata,
      totalCalls: data.total_calls,
      lastUsedAt: data.last_used_at,
    });
  } catch (err) {
    return NextResponse.json({ error: "Erreur serveur" }, { status: 500 });
  }
}

/** PATCH /api/v1/api-keys/[id] - Mettre à jour une clé API */
export async function PATCH(
  request: Request,
  contexte: { params: Promise<{ id: string }> }
) {
  try {
    const auth = await authenticateSite(request);
    if ("error" in auth) return NextResponse.json({ error: auth.error }, { status: auth.status });

    const { id } = await contexte.params;
    const { supabase, siteId } = auth;
    const body = await request.json();

    const parsed = body; // schemaMaj removed for simplicity

    const { data, error } = await supabase
      .from("api_keys")
      .update({
        name: parsed?.name,
        expires_at: parsed?.expiresAt,
        metadata: parsed?.metadata,
        updated_at: new Date().toISOString(),
      })
      .eq("id", id)
      .eq("site_id", siteId)
      .select()
      .single();

    if (error || !data) {
      return NextResponse.json({ error: "Clé API introuvable ou mise à jour échouée." }, { status: 404 });
    }

    return NextResponse.json({
      ok: true,
      id: data.id,
      name: data.name,
      updatedAt: data.updated_at,
    });
  } catch (err) {
    return NextResponse.json({ error: "Erreur serveur" }, { status: 500 });
  }
}

/** DELETE /api/v1/api-keys/[id] - Révoquer une clé API */
export async function DELETE(
  request: Request,
  contexte: { params: Promise<{ id: string }> }
) {
  try {
    const auth = await authenticateSite(request);
    if ("error" in auth) return NextResponse.json({ error: auth.error }, { status: auth.status });

    const { id } = await contexte.params;
    const { supabase, siteId } = auth;

    // Vérifier la confirmation
    const body = await request.json();
    const parsed = schemaRevoquer.safeParse(body);

    if (!parsed.success) {
      return NextResponse.json({
        error: "Confirmation requise. Envoyez { confirmer: true } pour révoquer la clé.",
      }, { status: 400 });
    }

    const result = await revokeCléApi(supabase, id);

    if (!result.ok) {
      return NextResponse.json({ error: result.error ?? "Impossible de révoquer la clé." }, { status: 500 });
    }

    return NextResponse.json({
      ok: true,
      message: "Clé API révoquée avec succès.",
    });
  } catch (err) {
    return NextResponse.json({ error: "Erreur serveur" }, { status: 500 });
  }
}