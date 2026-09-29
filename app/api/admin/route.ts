import { NextResponse } from "next/server";
import { createClient, type SupabaseClient } from "@supabase/supabase-js";
import { z } from "zod";
import { requirePlatformAdmin } from "@/lib/platform-admin-auth";
import { getAdminClient } from "@/lib/supabase-admin";

const updateSchema = z.discriminatedUnion("kind", [
  z.object({ kind: z.literal("site"), id: z.string().uuid(), name: z.string().trim().min(2).max(120) }),
  z.object({ kind: z.literal("tenant"), id: z.string().uuid(), status: z.enum(["active", "suspended"]) }),
  z.object({ kind: z.literal("lead"), id: z.string().uuid(), status: z.enum(["nouveau", "contacte", "termine"]) }),
  z.object({ kind: z.literal("ticket"), id: z.string().uuid(), status: z.enum(["ouvert", "en_cours", "resolu"]) }),
  z.object({ kind: z.literal("offer"), id: z.string().uuid(), title: z.string().trim().min(3).max(120).optional(), description: z.string().trim().min(3).max(280).optional(), whatsapp_message: z.string().trim().max(500).optional(), active: z.boolean().optional(), display_order: z.number().int().min(0).max(999).optional() }),
  z.object({ kind: z.literal("agency"), name: z.string().trim().min(2).max(80), whatsapp: z.string().trim().max(20).nullable(), email: z.string().trim().max(160).nullable(), website: z.string().trim().max(300).nullable() }),
]);

const createSchema = z.discriminatedUnion("kind", [
  z.object({
    kind: z.literal("announcement"),
    title: z.string().trim().min(3).max(160),
    body: z.string().trim().min(3).max(4000),
    severity: z.enum(["info", "warning", "critical"]),
    target_site_ids: z.array(z.string().uuid()).nullable(),
    ends_at: z.string().datetime().nullable(),
  }),
  z.object({
    kind: z.literal("offer"),
    title: z.string().trim().min(3).max(120),
    description: z.string().trim().min(3).max(280),
    whatsapp_message: z.string().trim().min(3).max(500),
  }),
  z.object({
    kind: z.literal("site_admin"),
    tenant_id: z.string().uuid(),
    email: z.string().trim().toLowerCase().email().max(254),
    role: z.enum(["admin", "customer"]),
  }),
]);

const deleteSchema = z.discriminatedUnion("kind", [
  z.object({ kind: z.literal("announcement"), id: z.string().uuid() }),
  z.object({ kind: z.literal("offer"), id: z.string().uuid() }),
  z.object({ kind: z.literal("site_admin"), tenant_id: z.string().uuid(), user_id: z.string().uuid() }),
]);

const schemaByTenant = {
  "faso-mode": "faso_mode",
  "royal-shop": "royal_shop",
} as const;

// Un client par schéma, conservé en mémoire : le tableau de bord appelle
// cette route à chaque rafraîchissement et recréait un client HTTP
// par tenant et par requête.
// Le client est cree avec un schema dynamique, d'ou un type volontairement
// large : on n'utilise ici que from().select({ count }).
const clientsParSchema = new Map<string, SupabaseClient<any, any, any>>();

function clientTenant(schema: string) {
  const existant = clientsParSchema.get(schema);
  if (existant) return existant;
  const client = createClient(
    process.env.NEXT_PUBLIC_SUPABASE_URL!,
    process.env.SUPABASE_SERVICE_ROLE_KEY!,
    { db: { schema }, auth: { autoRefreshToken: false, persistSession: false } },
  );
  clientsParSchema.set(schema, client);
  return client;
}

/**
 * Registre des appartenances, groupe par espace.
 *
 * Lu a part et volontairement tolerant : la fonction `admin_roster` n'existe
 * qu'apres la migration des administrateurs par site. Sans elle — base encore
 * en cours de mise a niveau — l'onglet doit simplement rester vide, pas mettre
 * tout le tableau de bord hors service.
 */
async function lireRegistreAdmins(supabase: SupabaseClient<any, any, any>) {
  const { data, error } = await supabase.rpc("admin_roster");
  if (error) {
    console.error("[mgs-admin] Registre des administrateurs indisponible.", error.message);
    return [];
  }
  return data ?? [];
}

export async function GET(request: Request) {
  const authorization = await requirePlatformAdmin(request);
  if ("response" in authorization) return authorization.response;

  try {
    const supabase = getAdminClient();
    const [tenantsResult, sitesResult, leadsResult, ticketsResult, announcementsResult] = await Promise.all([
      supabase.from("tenants").select("id,slug,name,status,created_at").order("name"),
      supabase.from("sites").select("id,name,tenant_id,key_id,template_version,last_seen_at,health_status,created_at").order("name"),
      supabase.from("leads").select("id,name,email,phone,message,status,created_at").order("created_at", { ascending: false }).limit(50),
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

      const tenantClient = clientTenant(schema);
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

    // Lu à part et volontairement tolérant : avant l'application de la migration
    // agency_catalog, ou en cas d'incident, l'onglet « Paramètres agence » reste
    // simplement vide au lieu de rendre tout le tableau de bord indisponible.
    const [settingsResult, offersResult] = await Promise.all([
      supabase.from("agency_settings").select("name,whatsapp,email,website").eq("id", true).maybeSingle(),
      supabase.from("agency_offers").select("id,title,description,whatsapp_message,active,display_order").order("display_order"),
    ]);
    const agencyError = settingsResult.error ?? offersResult.error;
    if (agencyError) console.error("[mgs-admin] Agency catalogue unavailable.", agencyError);
    const agency = agencyError
      ? null
      : {
          settings: settingsResult.data ?? { name: "MindGraphixSolution", whatsapp: null, email: null, website: null },
          offers: offersResult.data ?? [],
        };

    return NextResponse.json({
      admin_email: authorization.email,
      tenants,
      sites: liveSites,
      leads: leadsResult.data ?? [],
      tickets,
      announcements: announcementsResult.data ?? [],
      agency,
      commerce,
      admins: await lireRegistreAdmins(supabase),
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
  const payload = parsed.data;

  if (payload.kind === "agency") {
    const whatsapp = payload.whatsapp?.replace(/\D/g, "") || null;
    const email = payload.email?.trim() || null;
    const website = payload.website?.trim() || null;
    if (email && !/^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/.test(email)) {
      return NextResponse.json({ error: "L’adresse email n’est pas valide." }, { status: 400 });
    }
    if (website && !/^https?:\/\/\S+$/i.test(website)) {
      return NextResponse.json({ error: "L’adresse du site doit commencer par https://." }, { status: 400 });
    }
    const { error } = await supabase
      .from("agency_settings")
      .upsert({ id: true, name: payload.name, whatsapp, email, website, updated_at: new Date().toISOString() });
    if (error) {
      console.error("[mgs-admin] Agency settings update failed.", error);
      return NextResponse.json({ error: "Coordonnées non enregistrées." }, { status: 503 });
    }
    return NextResponse.json({ ok: true });
  }

  const { kind, id, ...values } = payload;
  const table = kind === "site" ? "sites" : kind === "tenant" ? "tenants" : kind === "lead" ? "leads" : kind === "ticket" ? "tickets" : "agency_offers";
  const cleanValues = Object.fromEntries(Object.entries(values).filter(([, value]) => value !== undefined));
  if (!Object.keys(cleanValues).length) return NextResponse.json({ error: "Modification invalide." }, { status: 400 });

  const { error } = await supabase.from(table).update(cleanValues).eq("id", id);
  if (error) {
    console.error("[mgs-admin] Record update failed.", { kind, error });
    return NextResponse.json({ error: "Modification non enregistrée." }, { status: 503 });
  }
  return NextResponse.json({ ok: true });
}

export async function POST(request: Request) {
  const authorization = await requirePlatformAdmin(request);
  if ("response" in authorization) return authorization.response;

  const parsed = createSchema.safeParse(await request.json().catch(() => null));
  if (!parsed.success) {
    return NextResponse.json({ error: parsed.error.issues[0]?.path[0] === "kind" ? "Type d’envoi non reconnu." : "Annonce invalide." }, { status: 400 });
  }
  const payload = parsed.data;
  if (payload.kind === "site_admin") {
    const { tenant_id, email, role } = payload;
    const admin = getAdminClient();

    // La colonne de rattachement est une cle etrangere vers auth.users : il faut
    // un compte. `user_id_par_email` evite de parcourir la liste des comptes.
    const { data: found, error: lookupError } = await admin.rpc("user_id_par_email", { p_email: email });
    if (lookupError) {
      console.error("[mgs-admin] Recherche du compte impossible.", lookupError.message);
      return NextResponse.json({ error: "Recherche du compte impossible." }, { status: 503 });
    }

    let userId: string | null = found ?? null;
    let cree = false;

    if (!userId) {
      // Compte absent : on le cree en « non confirme ». La personne n'a pas
      // encore demarre de session, donc aucun mot de passe n'est defini. Son
      // premier lien de connexion le confirmera.
      const { data: created, error: createError } = await admin.auth.admin.createUser({
        email,
        email_confirm: false,
      });
      if (createError) {
        console.error("[mgs-admin] Creation du compte impossible.", createError.message);
        return NextResponse.json(
          { error: "Aucun compte ne correspond à cette adresse et sa création a échoué." },
          { status: 502 },
        );
      }
      userId = created.user.id;
      cree = true;
    }

    const { error: upsertError } = await admin
      .from("tenant_memberships")
      .upsert({ tenant_id, user_id: userId, role }, { onConflict: "tenant_id,user_id" });
    if (upsertError) {
      console.error("[mgs-admin] Attribution impossible.", upsertError.message);
      return NextResponse.json({ error: "Administrateur non enregistré." }, { status: 503 });
    }

    return NextResponse.json({ ok: true, user_id: userId, compte_cree: cree }, { status: 201 });
  }

  if (payload.kind === "offer") {
    const { title, description, whatsapp_message } = payload;
    const { data: last } = await getAdminClient()
      .from("agency_offers")
      .select("display_order")
      .order("display_order", { ascending: false })
      .limit(1)
      .maybeSingle();
    const { error } = await getAdminClient()
      .from("agency_offers")
      .insert({ title, description, whatsapp_message, display_order: (last?.display_order ?? 0) + 1 });
    if (error) {
      console.error("[mgs-admin] Offer creation failed.", error);
      return NextResponse.json({ error: "Offre non enregistrée." }, { status: 503 });
    }
    return NextResponse.json({ ok: true }, { status: 201 });
  }

  const { kind: _kind, ...announcement } = payload;
  const { error } = await getAdminClient().from("announcements").insert(announcement);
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

  const { kind } = parsed.data;

  if (kind === "site_admin") {
    const { tenant_id, user_id } = parsed.data;
    const admin = getAdminClient();

    // Retirer le dernier administrateur d'un espace le laisserait sans personne
    // nommee pour le piloter. L'administrateur MGS reste accessible par son
    // registre, mais l'espace lui-meme ne doit pas se retrouver sans gestion.
    const { data: admins, error: adminsError } = await admin
      .from("tenant_memberships")
      .select("user_id")
      .eq("tenant_id", tenant_id)
      .in("role", ["owner", "admin"]);
    if (adminsError) {
      console.error("[mgs-admin] Lecture des administrateurs impossible.", adminsError.message);
      return NextResponse.json({ error: "Suppression impossible." }, { status: 503 });
    }
    if ((admins ?? []).length <= 1 && (admins ?? []).some((row) => row.user_id === user_id)) {
      return NextResponse.json(
        { error: "Impossible de retirer le dernier administrateur de cet espace. Nommez d’abord quelqu’un d’autre." },
        { status: 409 },
      );
    }

    const { error } = await admin.from("tenant_memberships").delete().eq("tenant_id", tenant_id).eq("user_id", user_id);
    if (error) {
      console.error("[mgs-admin] Retrait impossible.", error.message);
      return NextResponse.json({ error: "Administrateur non retiré." }, { status: 503 });
    }
    return NextResponse.json({ ok: true });
  }

  const { id } = parsed.data;
  const table = kind === "offer" ? "agency_offers" : "announcements";
  const { error } = await getAdminClient().from(table).delete().eq("id", id);
  if (error) {
    console.error("[mgs-admin] Record deletion failed.", { kind, error });
    return NextResponse.json({ error: kind === "offer" ? "Offre non supprimée." : "Annonce non supprimée." }, { status: 503 });
  }
  return NextResponse.json({ ok: true });
}
