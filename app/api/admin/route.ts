import { NextResponse } from "next/server";
import { createClient } from "@supabase/supabase-js";
import { z } from "zod";
import { requirePlatformAdmin } from "@/lib/platform-admin-auth";
import { getAdminClient } from "@/lib/supabase-admin";

const updateSchema = z.discriminatedUnion("kind", [
  z.object({ kind: z.literal("site"), id: z.string().uuid(), name: z.string().trim().min(2).max(120) }),
  z.object({ kind: z.literal("tenant"), id: z.string().uuid(), status: z.enum(["active", "suspended"]) }),
  z.object({ kind: z.literal("lead"), id: z.string().uuid(), status: z.enum(["nouveau", "contacte", "termine"]) }),
  z.object({ kind: z.literal("ticket"), id: z.string().uuid(), status: z.enum(["ouvert", "en_cours", "resolu"]) }),
]);

const announcementSchema = z.object({
  title: z.string().trim().min(3).max(160),
  body: z.string().trim().min(3).max(4000),
  severity: z.enum(["info", "warning", "critical"]),
  target_site_ids: z.array(z.string().uuid()).nullable(),
  ends_at: z.string().datetime().nullable(),
});

const deleteSchema = z.object({
  kind: z.literal("announcement"),
  id: z.string().uuid(),
});

const schemaByTenant = {
  "faso-mode": "faso_mode",
  "royal-shop": "royal_shop",
} as const;

export async function GET(request: Request) {
  const authorization = await requirePlatformAdmin(request);
  if ("response" in authorization) return authorization.response;

  try {
    const supabase = getAdminClient();
    const [tenantsResult, sitesResult, leadsResult, ticketsResult, announcementsResult] = await Promise.all([
      supabase.from("tenants").select("id,slug,name,status,created_at").order("name"),
      supabase.from("sites").select("id,name,tenant_id,key_id,template_version,last_seen_at,health_status,created_at").order("name"),
      supabase.from("leads").select("id,name,email,message,status,created_at").order("created_at", { ascending: false }).limit(50),
      supabase.from("tickets").select("id,site_id,requester_name,requester_email,category,subject,message,status,created_at").order("created_at", { ascending: false }).limit(50),
      supabase.from("announcements").select("id,title,body,severity,target_site_ids,starts_at,ends_at").order("starts_at", { ascending: false }).limit(20),
    ]);
    const dataResults = [tenantsResult, sitesResult, leadsResult, ticketsResult, announcementsResult];
    const queryError = dataResults.find((result) => result.error)?.error;
    if (queryError) {
      console.error("[mgs-admin] Dashboard query failed.", queryError);
      return NextResponse.json({ error: "Impossible de charger les données du tableau de bord." }, { status: 503 });
    }

    const tenants = tenantsResult.data ?? [];
    const commerce = await Promise.all(tenants.map(async (tenant) => {
      const schema = schemaByTenant[tenant.slug as keyof typeof schemaByTenant];
      if (!schema) return { tenant_id: tenant.id, slug: tenant.slug, products: 0, orders: 0 };

      const tenantClient = createClient(
        process.env.NEXT_PUBLIC_SUPABASE_URL!,
        process.env.SUPABASE_SERVICE_ROLE_KEY!,
        { db: { schema }, auth: { autoRefreshToken: false, persistSession: false } },
      );
      const [products, orders] = await Promise.all([
        tenantClient.from("products").select("id", { count: "exact", head: true }),
        tenantClient.from("orders").select("id", { count: "exact", head: true }),
      ]);
      if (products.error || orders.error) {
        console.error("[mgs-admin] Tenant summary query failed.", {
          tenant: tenant.slug,
          error: products.error ?? orders.error,
        });
        throw new Error("Impossible de charger les statistiques de la boutique.");
      }
      return { tenant_id: tenant.id, slug: tenant.slug, products: products.count ?? 0, orders: orders.count ?? 0 };
    }));

    const sites = sitesResult.data ?? [];
    const now = Date.now();
    const liveSites = sites.map((site) => ({
      ...site,
      online: Boolean(site.last_seen_at && now - Date.parse(site.last_seen_at) < 90 * 60 * 1000),
    }));
    const siteNames = new Map(sites.map((site) => [site.id, site.name]));
    const tickets = (ticketsResult.data ?? []).map((ticket) => ({
      ...ticket,
      site_name: siteNames.get(ticket.site_id) ?? "Site inconnu",
    }));

    return NextResponse.json({
      admin_email: authorization.email,
      tenants,
      sites: liveSites,
      leads: leadsResult.data ?? [],
      tickets,
      announcements: announcementsResult.data ?? [],
      commerce,
      metrics: {
        active_tenants: tenants.filter((tenant) => tenant.status === "active").length,
        live_sites: liveSites.filter((site) => site.online).length,
        open_leads: (leadsResult.data ?? []).filter((lead) => lead.status === "nouveau").length,
        open_tickets: (ticketsResult.data ?? []).filter((ticket) => ticket.status === "ouvert").length,
      },
      billing_configured: false,
    });
  } catch (error) {
    console.error("[mgs-admin] Dashboard failed.", error);
    return NextResponse.json({ error: "Le tableau de bord est momentanément indisponible." }, { status: 503 });
  }
}

export async function PATCH(request: Request) {
  const authorization = await requirePlatformAdmin(request);
  if ("response" in authorization) return authorization.response;

  const parsed = updateSchema.safeParse(await request.json().catch(() => null));
  if (!parsed.success) return NextResponse.json({ error: "Modification invalide." }, { status: 400 });

  const supabase = getAdminClient();
  const { kind, id, ...values } = parsed.data;
  const table = kind === "site" ? "sites" : kind === "tenant" ? "tenants" : kind === "lead" ? "leads" : "tickets";
  const { error } = await supabase.from(table).update(values).eq("id", id);
  if (error) {
    console.error("[mgs-admin] Record update failed.", { kind, error });
    return NextResponse.json({ error: "Modification non enregistrée." }, { status: 503 });
  }
  return NextResponse.json({ ok: true });
}

export async function POST(request: Request) {
  const authorization = await requirePlatformAdmin(request);
  if ("response" in authorization) return authorization.response;

  const parsed = announcementSchema.safeParse(await request.json().catch(() => null));
  if (!parsed.success) return NextResponse.json({ error: "Annonce invalide." }, { status: 400 });
  const { error } = await getAdminClient().from("announcements").insert(parsed.data);
  if (error) {
    console.error("[mgs-admin] Announcement creation failed.", error);
    return NextResponse.json({ error: "Annonce non enregistrée." }, { status: 503 });
  }
  return NextResponse.json({ ok: true }, { status: 201 });
}

export async function DELETE(request: Request) {
  const authorization = await requirePlatformAdmin(request);
  if ("response" in authorization) return authorization.response;

  const parsed = deleteSchema.safeParse(await request.json().catch(() => null));
  if (!parsed.success) return NextResponse.json({ error: "Suppression invalide." }, { status: 400 });
  const { error } = await getAdminClient().from("announcements").delete().eq("id", parsed.data.id);
  if (error) {
    console.error("[mgs-admin] Announcement deletion failed.", error);
    return NextResponse.json({ error: "Annonce non supprimée." }, { status: 503 });
  }
  return NextResponse.json({ ok: true });
}
