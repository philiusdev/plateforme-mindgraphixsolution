import { NextResponse } from "next/server";
import { z } from "zod";

import { authenticateSite } from "@/lib/site-auth";
import { genererWebhookId } from "@/lib/webhooks/signing";
import { WEBHOOK_EVENTS, type WebhookEventName } from "@/lib/webhooks/events";
import { verifierUrlWebhook } from "@/lib/webhooks/url";

const schemaCreer = z.object({
  url: z.string().url("L'URL du webhook est invalide."),
  secret: z.string().min(16, "Le secret doit faire au moins 16 caractères."),
  evenements: z.array(z.enum(Object.values(WEBHOOK_EVENTS) as [WebhookEventName, ...WebhookEventName[]])).min(1, "Au moins un événement requis."),
  actif: z.boolean().optional(),
});

/**
 * Gestion des webhooks sortants configurables.
 *
 * GET  : liste les webhooks configurés pour ce site
 * POST : crée un nouveau webhook
 */
export async function GET(request: Request) {
  const auth = await authenticateSite(request);
  if ("error" in auth) return NextResponse.json({ error: auth.error }, { status: auth.status });

  const { supabase, siteId } = auth;

  const { data, error } = await supabase
    .from("webhooks_config")
    .select("id,site_id,url,evenements,actif,dernier_envoi,nombre_envois,nombre_echecs,created_at,updated_at")
    .eq("site_id", siteId)
    .order("created_at", { ascending: false });

  if (error) {
    return NextResponse.json({ error: "Impossible de lister les webhooks." }, { status: 500 });
  }

  return NextResponse.json({ webhooks: data ?? [] }, { headers: { "Cache-Control": "no-store, private" } });
}

export async function POST(request: Request) {
  const auth = await authenticateSite(request);
  if ("error" in auth) return NextResponse.json({ error: auth.error }, { status: auth.status });

  const { supabase, siteId } = auth;
  const parsed = schemaCreer.safeParse(await request.json().catch(() => null));
  if (!parsed.success) {
    return NextResponse.json(
      { error: "Données invalides.", champs: parsed.error.issues },
      { status: 400 },
    );
  }

  const urlRefusee = verifierUrlWebhook(parsed.data.url);
  if (urlRefusee) {
    return NextResponse.json({ error: urlRefusee }, { status: 400 });
  }

  const id = genererWebhookId();
  const maintenant = new Date().toISOString();

  const { data, error } = await supabase
    .from("webhooks_config")
    .insert({
      id,
      site_id: siteId,
      url: parsed.data.url,
      secret: parsed.data.secret,
      evenements: parsed.data.evenements,
      actif: parsed.data.actif ?? true,
      dernier_envoi: null,
      nombre_envois: 0,
      nombre_echecs: 0,
      created_at: maintenant,
      updated_at: maintenant,
    })
    .select("id,site_id,url,evenements,actif,dernier_envoi,nombre_envois,nombre_echecs,created_at,updated_at")
    .single();

  if (error || !data) {
    return NextResponse.json({ error: error?.message ?? "Impossible de créer le webhook." }, { status: 500 });
  }

  return NextResponse.json({ webhook: data }, { status: 201, headers: { "Cache-Control": "no-store, private" } });
}