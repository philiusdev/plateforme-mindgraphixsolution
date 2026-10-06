import { NextResponse } from "next/server";
import { z } from "zod";
import { authenticateSite } from "@/lib/site-auth";

const detailsSchema = z.object({
  article: z.string().max(160).optional(),
  commande: z.string().max(80).optional(),
  montant: z.string().max(40).optional(),
  quantite: z.string().max(20).optional(),
  statut_avant: z.string().max(60).optional(),
  statut_apres: z.string().max(60).optional(),
  paiement_avant: z.string().max(60).optional(),
  paiement_apres: z.string().max(60).optional(),
}).strict();

const eventSchema = z.object({
  source_event_id: z.string().uuid(),
  actor_id: z.string().uuid().nullable(),
  actor_label: z.string().trim().min(2).max(120),
  actor_kind: z.enum(["client", "equipe", "systeme"]),
  action: z.enum(["connexion", "deconnexion", "creation", "modification", "suppression", "paiement_envoye"]),
  resource: z.enum([
    "auth.users",
    "orders",
    "order_items",
    "payment_proofs",
    "rfqs",
    "messages",
    "profiles",
    "cart_items",
    "addresses",
  ]),
  resource_id: z.string().max(120).nullable(),
  occurred_at: z.string().datetime({ offset: true }),
  details: detailsSchema,
});

const payloadSchema = z.object({
  events: z.array(eventSchema).min(1).max(100),
}).strict();

/**
 * Receptionne les evenements minimaux emis par un projet client.
 *
 * L'identite de la boutique vient exclusivement de authenticateSite. Les
 * projets clients ne peuvent ni choisir un tenant, ni inscrire un evenement
 * directement depuis le navigateur avec un secret de plateforme.
 */
export async function POST(request: Request) {
  const auth = await authenticateSite(request);
  if ("error" in auth) return NextResponse.json({ error: auth.error }, { status: auth.status });

  const parsed = payloadSchema.safeParse(await request.json().catch(() => null));
  if (!parsed.success) {
    return NextResponse.json({ error: "Evenements invalides." }, { status: 400 });
  }

  const rows = parsed.data.events.map(({ occurred_at, ...event }) => ({
    ...event,
    created_at: occurred_at,
    tenant_id: auth.tenantId,
    site_id: auth.siteId,
  }));
  const { error } = await auth.supabase
    .from("customer_activity")
    .upsert(rows, { onConflict: "site_id,source_event_id", ignoreDuplicates: true });

  if (error) {
    console.error("[mgs-api] Relais d'activite client impossible.", error.message);
    return NextResponse.json({ error: "Activite non enregistree." }, { status: 503 });
  }

  return NextResponse.json({ ok: true, recus: rows.length }, { status: 202 });
}
