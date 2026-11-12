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
      .select("id,name,status,created_at,expires_at,metadata,total_calls,last_used_at")
      .eq("id", id)
      .eq("site_id", siteId)
      .maybeSingle();

    if (error || !data) {
      return NextResponse.json({ error: "Clé API introuvable." }, { status: 404 });
    }

    return NextResponse.json(
      {
        id: data.id,
        name: data.name,
        status: data.status,
        createdAt: data.created_at,
        expiresAt: data.expires_at,
        metadata: data.metadata,
        totalCalls: data.total_calls,
        lastUsedAt: data.last_used_at,
      },
      { headers: { "Cache-Control": "no-store, private" } },
    );
  } catch (err) {
    return NextResponse.json({ error: "Erreur serveur" }, { status: 500 });
  }
}

const schemaMaj = z
  .object({
    name: z.string().min(3).max(120).optional(),
    expiresAt: z.string().datetime().nullable().optional(),
    metadata: z.record(z.string(), z.unknown()).optional(),
  })
  .strict()
  .refine((value) => Object.keys(value).length > 0, {
    message: "Aucun champ valide à mettre à jour.",
  });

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
    const body = await request.json().catch(() => null);

    const parsed = schemaMaj.safeParse(body);
    if (!parsed.success) {
      return NextResponse.json({ error: "Données invalides", champs: parsed.error.issues }, { status: 400 });
    }

    const miseAJour: Record<string, unknown> = { updated_at: new Date().toISOString() };
    if (parsed.data.name !== undefined) miseAJour.name = parsed.data.name;
    if (parsed.data.expiresAt !== undefined) miseAJour.expires_at = parsed.data.expiresAt;
    if (parsed.data.metadata !== undefined) miseAJour.metadata = parsed.data.metadata;

    const { data, error } = await supabase
      .from("api_keys")
      .update(miseAJour)
      .eq("id", id)
      .eq("site_id", siteId)
      .select("id,name,updated_at")
      .single();

    if (error || !data) {
      return NextResponse.json({ error: "Clé API introuvable ou mise à jour échouée." }, { status: 404 });
    }

    return NextResponse.json(
      { ok: true, id: data.id, name: data.name, updatedAt: data.updated_at },
      { headers: { "Cache-Control": "no-store, private" } },
    );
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
    const body = await request.json().catch(() => null);
    const parsed = schemaRevoquer.safeParse(body);

    if (!parsed.success) {
      return NextResponse.json({
        error: "Confirmation requise. Envoyez { confirmer: true } pour révoquer la clé.",
      }, { status: 400 });
    }

    const { data: cle, error: erreurLecture } = await supabase
      .from("api_keys")
      .select("id")
      .eq("id", id)
      .eq("site_id", siteId)
      .maybeSingle();
    if (erreurLecture || !cle) {
      return NextResponse.json({ error: "Clé API introuvable." }, { status: 404 });
    }

    const result = await revokeCléApi(supabase, id);

    if (!result.ok) {
      return NextResponse.json({ error: result.error ?? "Impossible de révoquer la clé." }, { status: 503 });
    }

    return NextResponse.json(
      { ok: true, message: "Clé API révoquée avec succès." },
      { headers: { "Cache-Control": "no-store, private" } },
    );
  } catch (err) {
    return NextResponse.json({ error: "Erreur serveur" }, { status: 500 });
  }
}