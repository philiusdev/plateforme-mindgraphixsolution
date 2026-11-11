import { NextResponse } from "next/server";
import { z } from "zod";

import { authenticateSite } from "@/lib/site-auth";
import { verifierUrlWebhook } from "@/lib/webhooks/url";

const schemaMaj = z.object({
  url: z.string().url().optional(),
  secret: z.string().min(16).optional(),
  evenements: z.array(z.string()).optional(),
  actif: z.boolean().optional(),
});

/**
 * Détail et modification d'un webhook.
 *
 * GET   : retourne le détail d'un webhook (sans le secret)
 * PATCH : met à jour la configuration
 * DELETE: supprime le webhook
 */
export async function GET(
  request: Request,
  contexte: { params: Promise<{ id: string }> },
) {
  const auth = await authenticateSite(request);
  if ("error" in auth) return NextResponse.json({ error: auth.error }, { status: auth.status });

  const { id } = await contexte.params;
  const { supabase, siteId } = auth;

  const { data, error } = await supabase
    .from("webhooks_config")
    .select("id, url, evenements, actif, dernier_envoi, nombre_envois, nombre_echecs, created_at, updated_at")
    .eq("id", id)
    .eq("site_id", siteId)
    .maybeSingle();

  if (error || !data) {
    return NextResponse.json({ error: "Webhook introuvable." }, { status: 404 });
  }

  return NextResponse.json({ webhook: data }, { headers: { "Cache-Control": "no-store, private" } });
}

export async function PATCH(
  request: Request,
  contexte: { params: Promise<{ id: string }> },
) {
  const auth = await authenticateSite(request);
  if ("error" in auth) return NextResponse.json({ error: auth.error }, { status: auth.status });

  const { id } = await contexte.params;
  const { supabase, siteId } = auth;
  const parsed = schemaMaj.safeParse(await request.json().catch(() => null));
  if (!parsed.success) {
    return NextResponse.json({ error: "Données invalides.", champs: parsed.error.issues }, { status: 400 });
  }

  if (parsed.data.url) {
    const urlRefusee = verifierUrlWebhook(parsed.data.url);
    if (urlRefusee) {
      return NextResponse.json({ error: urlRefusee }, { status: 400 });
    }
  }

  const miseAJour: Record<string, unknown> = { updated_at: new Date().toISOString() };
  if (parsed.data.url !== undefined) miseAJour.url = parsed.data.url;
  if (parsed.data.secret !== undefined) miseAJour.secret = parsed.data.secret;
  if (parsed.data.evenements !== undefined) miseAJour.evenements = parsed.data.evenements;
  if (parsed.data.actif !== undefined) miseAJour.actif = parsed.data.actif;

  const { data, error } = await supabase
    .from("webhooks_config")
    .update(miseAJour)
    .eq("id", id)
    .eq("site_id", siteId)
    .select("id, url, evenements, actif, dernier_envoi, nombre_envois, nombre_echecs, created_at, updated_at")
    .single();

  if (error || !data) {
    return NextResponse.json({ error: "Webhook introuvable ou impossible à mettre à jour." }, { status: 404 });
  }

  return NextResponse.json({ webhook: data }, { headers: { "Cache-Control": "no-store, private" } });
}

export async function DELETE(
  request: Request,
  contexte: { params: Promise<{ id: string }> },
) {
  const auth = await authenticateSite(request);
  if ("error" in auth) return NextResponse.json({ error: auth.error }, { status: auth.status });

  const { id } = await contexte.params;
  const { supabase, siteId } = auth;

  const { error } = await supabase
    .from("webhooks_config")
    .delete()
    .eq("id", id)
    .eq("site_id", siteId);

  if (error) {
    return NextResponse.json({ error: "Impossible de supprimer le webhook." }, { status: 500 });
  }

  return NextResponse.json({ ok: true, message: "Webhook supprimé." }, { headers: { "Cache-Control": "no-store, private" } });
}