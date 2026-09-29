import { NextResponse } from "next/server";
import { createClient, type SupabaseClient } from "@supabase/supabase-js";
import { z } from "zod";
import { requirePlatformAdmin } from "@/lib/platform-admin-auth";
import { getAdminClient } from "@/lib/supabase-admin";
import { situationFacturation } from "@/lib/billing/provider";
import { enregistrerProbes, siteEstActif } from "@/lib/site-availability";

const updateSchema = z.discriminatedUnion("kind", [
  z.object({ kind: z.literal("site"), id: z.string().uuid(), name: z.string().trim().min(2).max(120) }),
  z.object({ kind: z.literal("tenant"), id: z.string().uuid(), status: z.enum(["active", "suspended"]) }),
  z.object({ kind: z.literal("lead"), id: z.string().uuid(), status: z.enum(["nouveau", "contacte", "termine"]) }),
  z.object({ kind: z.literal("ticket"), id: z.string().uuid(), status: z.enum(["ouvert", "en_cours", "resolu"]) }),
  z.object({ kind: z.literal("offer"), id: z.string().uuid(), title: z.string().trim().min(3).max(120).optional(), description: z.string().trim().min(3).max(280).optional(), whatsapp_message: z.string().trim().max(500).optional(), active: z.boolean().optional(), display_order: z.number().int().min(0).max(999).optional() }),
  z.object({ kind: z.literal("agency"), name: z.string().trim().min(2).max(80), whatsapp: z.string().trim().max(20).nullable(), email: z.string().trim().max(160).nullable(), website: z.string().trim().max(300).nullable() }),
  z.object({ kind: z.literal("billing_settings"), require_active_subscription: z.boolean() }),
  z.object({ kind: z.literal("billing_subscription"), id: z.string().uuid(), status: z.enum(["trialing", "active", "past_due", "canceled", "unpaid", "incomplete"]), current_period_end: z.string().datetime().nullable(), cancel_at_period_end: z.boolean().optional() }),
  z.object({ kind: z.literal("billing_invoice"), id: z.string().uuid(), status: z.enum(["draft", "open", "paid", "void", "uncollectible"]), paid_at: z.string().datetime().nullable() }),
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
  z.object({
    kind: z.literal("billing_subscription"),
    tenant_id: z.string().uuid(),
    plan_id: z.string().uuid(),
    // Une periode de grace expliquee vaut mieux qu'un acces coupe : c'est ce
    // qui evite qu'un client decouvre la coupure en essayant de commander.
    grace_days: z.number().int().min(0).max(90).default(0),
    status: z.enum(["trialing", "active", "past_due"]).default("active"),
  }),
  z.object({
    kind: z.literal("billing_invoice"),
    tenant_id: z.string().uuid(),
    plan_id: z.string().uuid(),
    period_start: z.string().date(),
    period_end: z.string().date(),
    due_days: z.number().int().min(0).max(60).default(15),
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

// Facturation : on tolere l'absence des tables pour qu'un environnement ou la
// migration n'a pas encore ete appliquee affiche quand meme le tableau de bord.
async function lireFacturation(supabase: SupabaseClient<any, any, any>) {
  const indisponible = { disponible: false, situation: null, reglage: null, plans: [], abonnements: [], factures_impayees: [], revenu_mensuel_cents: 0, total_impaye_cents: 0 };
  const situation = situationFacturation();

  const { data: reglage, error: erreurReglage } = await supabase
    .from("billing_settings")
    .select("require_active_subscription,default_currency")
    .eq("id", true)
    .maybeSingle();
  if (erreurReglage) {
    if (["42P01", "42703", "PGRST204"].includes(erreurReglage.code ?? "")) return indisponible;
    console.error("[mgs-admin] Reglage de facturation illisible.", erreurReglage.message);
    return indisponible;
  }

  const { data: abonnements, error: erreurAbonnements } = await supabase
    .from("billing_subscriptions")
    .select("id,tenant_id,status,provider,current_period_start,current_period_end,cancel_at_period_end,plan:billing_plans(code,name,price_cents,currency,billing_interval),tenant:tenants(slug,name)");
  if (erreurAbonnements) {
    console.error("[mgs-admin] Abonnements illisibles.", erreurAbonnements.message);
    return indisponible;
  }

  const { data: factures, error: erreurFactures } = await supabase
    .from("billing_invoices")
    .select("id,tenant_id,number,status,amount_cents,currency,due_at,tenant:tenants(slug,name)")
    .in("status", ["open", "uncollectible"])
    .order("due_at", { ascending: true });
  if (erreurFactures) {
    console.error("[mgs-admin] Factures impayees illisibles.", erreurFactures.message);
    return indisponible;
  }

  const { data: offres, error: erreurOffres } = await supabase
    .from("billing_plans")
    .select("id,code,name,description,price_cents,currency,billing_interval,features,trial_days,is_active,sort_order")
    .order("sort_order", { ascending: true });
  if (erreurOffres) {
    console.error("[mgs-admin] Offres illisibles.", erreurOffres.message);
    return indisponible;
  }

  const lignes = abonnements ?? [];
  // Revenu mensuel recurrent : seul un abonnement reellement actif compte. Un
  // abonnement echu ou a resilier ne rapporte rien, le compter gonflerait le
  // chiffre affiche et induirait en erreur.
  const revenu = lignes
    .filter((a) => a.status === "active" || a.status === "trialing")
    .reduce((total, a) => {
      const plan = Array.isArray(a.plan) ? a.plan[0] : a.plan;
      if (!plan || plan.billing_interval !== "month") return total;
      return total + (plan.price_cents ?? 0);
    }, 0);

  return {
    disponible: true,
    situation,
    reglage: reglage ?? { require_active_subscription: false, default_currency: "XOF" },
    plans: offres ?? [],
    abonnements: lignes,
    factures_impayees: factures ?? [],
    revenu_mensuel_cents: revenu,
    total_impaye_cents: (factures ?? []).reduce((total, f) => total + (f.amount_cents ?? 0), 0),
  };
}

export async function GET(request: Request) {
  const authorization = await requirePlatformAdmin(request);
  if ("response" in authorization) return authorization.response;

  try {
    const supabase = getAdminClient();
    const [tenantsResult, sitesResult, leadsResult, ticketsResult, announcementsResult] = await Promise.all([
      supabase.from("tenants").select("id,slug,name,status,created_at").order("name"),
      supabase.from("sites").select("id,name,tenant_id,key_id,template_version,last_seen_at,created_at,url,probed_at,reachable").order("name"),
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
    // Deux grandeurs distinctes, et non un seul « en ligne / hors ligne ».
    //
    //   joignable : l'adresse publique de la boutique repond-elle ? C'est ce que
    //               le client vit. C'est la seule question qui merite le mot
    //               « en ligne ».
    //   actif     : la boutique a-t-elle appele l'API recemment ? C'est une
    //               mesure d'activite. Une boutique joignable mais inactive
    //               n'est pas une panne : c'est une boutique sans visiteur.
    //
    // L'ancien etat unique confondait les deux, d'ou l'affichage de boutiques
    // parfaitement fonctionnelles comme eteintes des qu'elles n'avaient pas eu
    // de visite depuis deux heures.
    const probes = await enregistrerProbes(
      sites.map((site) => ({ id: site.id, url: site.url, probed_at: site.probed_at, reachable: site.reachable })),
    );
    const etatsParSite = new Map(probes.map((p) => [p.siteId, p.etat]));
    const liveSites = sites.map((site) => ({
      ...site,
      joignable: etatsParSite.get(site.id) ?? "inconnu",
      actif: siteEstActif(site.last_seen_at, now),
    }));
    const siteNames = new Map(sites.map((site) => [site.id, site.name]));
    const tickets = (ticketsResult.data ?? []).map((ticket) => ({
      ...ticket,
      site_name: siteNames.get(ticket.site_id) ?? "Site inconnu",
    }));

    // Lu à part et volontairement tolérant : avant l'application de la migration
    // agency_catalog, ou en cas d'incident, l'onglet « Mon agence » reste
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

    // Comme pour l'agence : une facturation illisible ne doit pas rendre tout le
    // tableau de bord indisponible.
    const facturation = await lireFacturation(supabase);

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
      billing: facturation,
      metrics: {
        active_tenants: tenants.filter((tenant) => tenant.status === "active").length,
        // Une boutique compte comme joignable des que son adresse repond. Une
        // boutique sans visite n'est pas pour autant hors service : les deux
        // mesures sont comptees separement.
        live_sites: liveSites.filter((site) => site.joignable === "joignable").length,
        unreachable_sites: liveSites.filter((site) => site.joignable === "injoignable").length,
        idle_sites: liveSites.filter((site) => site.joignable === "joignable" && !site.actif).length,
        open_leads: (leadsResult.data ?? []).filter((lead) => lead.status === "nouveau").length,
        open_tickets: (ticketsResult.data ?? []).filter((ticket) => ticket.status === "ouvert").length,
      },
      // Etat reel : l'API a-t-elle reussi a lire les tables de facturation ?
      billing_configured: facturation.disponible,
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

  if (payload.kind === "billing_settings") {
    const { error } = await supabase
      .from("billing_settings")
      .update({ require_active_subscription: payload.require_active_subscription })
      .eq("id", true);
    if (error) {
      console.error("[mgs-admin] Billing settings update failed.", error);
      return NextResponse.json({ error: "Réglage non enregistré." }, { status: 503 });
    }
    return NextResponse.json({ ok: true });
  }

  if (payload.kind === "billing_subscription") {
    // Allonger la periode de grace, sans jamais la raccourcir par accident.
    const valeurs: Record<string, unknown> = { status: payload.status };
    if (payload.current_period_end) {
      valeurs.current_period_end = payload.current_period_end;
    } else if (payload.status === "active" || payload.status === "trialing") {
      const debut = new Date();
      valeurs.current_period_start = debut.toISOString();
      valeurs.current_period_end = new Date(debut.getTime() + 31 * 86_400_000).toISOString();
    }
    if (payload.cancel_at_period_end !== undefined) valeurs.cancel_at_period_end = payload.cancel_at_period_end;
    if (payload.status === "canceled") valeurs.canceled_at = new Date().toISOString();

    const { error } = await supabase.from("billing_subscriptions").update(valeurs).eq("id", payload.id);
    if (error) {
      console.error("[mgs-admin] Billing subscription update failed.", error);
      return NextResponse.json({ error: "Abonnement non modifié." }, { status: 503 });
    }
    return NextResponse.json({ ok: true });
  }

  if (payload.kind === "billing_invoice") {
    // Marquer payee et changer le statut en meme temps : une facture « paid »
    // sans date de reglement, ou une date sans le statut, sont tous deux faux.
    if (payload.status === "paid" && !payload.paid_at) {
      return NextResponse.json({ error: "Indiquez la date de règlement." }, { status: 400 });
    }
    if (payload.status !== "paid" && payload.paid_at) {
      return NextResponse.json({ error: "Une date de règlement suppose une facture payée." }, { status: 400 });
    }

    // Une facture ne peut pas avoir ete reglee avant d'avoir ete emise. La
    // contrainte le refuserait, mais en renvoyant 503 : une erreur de saisie
    // serait presentee comme une panne du serveur.
    if (payload.paid_at) {
      const { data: facture } = await supabase
        .from("billing_invoices")
        .select("issued_at,number")
        .eq("id", payload.id)
        .maybeSingle();
      if (!facture) {
        return NextResponse.json({ error: "Facture introuvable." }, { status: 404 });
      }
      if (Date.parse(payload.paid_at) < Date.parse(facture.issued_at)) {
        return NextResponse.json(
          { error: `La date de règlement ne peut pas précéder l’émission de la facture ${facture.number}.` },
          { status: 400 },
        );
      }
    }

    const { error } = await supabase
      .from("billing_invoices")
      .update({ status: payload.status, paid_at: payload.paid_at })
      .eq("id", payload.id);
    if (error) {
      console.error("[mgs-admin] Billing invoice update failed.", error);
      return NextResponse.json({ error: "Facture non modifiée." }, { status: 503 });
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

  if (payload.kind === "billing_subscription") {
    const admin = getAdminClient();
    const { data: plan, error: erreurPlan } = await admin
      .from("billing_plans")
      .select("id,code,name,price_cents,currency,billing_interval,trial_days,is_active")
      .eq("id", payload.plan_id)
      .maybeSingle();
    if (erreurPlan || !plan) {
      return NextResponse.json({ error: "Offre introuvable." }, { status: 404 });
    }
    // Une offre retiree de la vente peut encoreysse abonner par erreur si on ne
    // verifie rien : elle reste en base pour la memoire des anciens clients, mais
    // on ne doit pas pouvoir y inscrire quelqu'un de nouveau.
    if (!plan.is_active) {
      return NextResponse.json(
        { error: `L'offre « ${plan.name} » n'est plus proposee. Reactivez-la avant d'y inscrire un espace.` },
        { status: 400 },
      );
    }

    const debut = new Date();
    const jours = payload.status === "trialing" && plan.trial_days > 0 ? plan.trial_days : 0;
    const debutEffectif = new Date(debut.getTime() + jours * 86_400_000);
    const fin = new Date(debutEffectif);
    if (plan.billing_interval === "year") fin.setFullYear(fin.getFullYear() + 1);
    else fin.setMonth(fin.getMonth() + 1);

    // Un espace ne peut avoir qu'un abonnement : on remplace plutot que
    // d'echouer sur la contrainte, pour ne pas coincer l'utilisateur.
    const { error } = await admin.from("billing_subscriptions").upsert(
      {
        tenant_id: payload.tenant_id,
        plan_id: plan.id,
        status: payload.status,
        provider: "none",
        current_period_start: debutEffectif.toISOString(),
        current_period_end: new Date(fin.getTime() + payload.grace_days * 86_400_000).toISOString(),
        cancel_at_period_end: false,
      },
      { onConflict: "tenant_id" },
    );
    if (error) {
      console.error("[mgs-admin] Billing subscription creation failed.", error);
      return NextResponse.json({ error: "Abonnement non enregistré." }, { status: 503 });
    }
    return NextResponse.json({ ok: true }, { status: 201 });
  }

  if (payload.kind === "billing_invoice") {
    const admin = getAdminClient();
    const { data: reglage } = await admin
      .from("billing_settings")
      .select("invoice_prefix,default_currency")
      .eq("id", true)
      .maybeSingle();
    const { data: plan, error: erreurPlan } = await admin
      .from("billing_plans")
      .select("id,name,price_cents,currency")
      .eq("id", payload.plan_id)
      .maybeSingle();
    if (erreurPlan || !plan) {
      return NextResponse.json({ error: "Offre introuvable." }, { status: 404 });
    }

    const devise = reglage?.default_currency ?? plan.currency ?? "XOF";
    const { data: numero, error: erreurNumero } = await admin.rpc("next_invoice_number", {
      p_prefix: reglage?.invoice_prefix ?? "MGS",
    });
    if (erreurNumero || !numero) {
      console.error("[mgs-admin] Numerotation de facture impossible.", erreurNumero?.message);
      return NextResponse.json({ error: "Numéro de facture indisponible." }, { status: 503 });
    }

    const { data: abonnement } = await admin
      .from("billing_subscriptions")
      .select("id")
      .eq("tenant_id", payload.tenant_id)
      .maybeSingle();

    // Pas de controle `is_active` ici, contrairement a la creation
    // d'abonnement : on DOIT pouvoir facturer une offre retiree de la vente. Un
    // client reste redevable de la periode qu'il a souscrite, meme si l'offre a
    // ete retiree depuis. Le refuser empecherait de cloturer un abonnement
    // existant.
    //
    // `plan_id` est en revanche renseigne : c'est ce qui permet au trigger de
    // 202609290014 de bloquer une facture rattachee a une offre inactive pour un
    // espace sans abonnement, la ou la ligne n'en serait pas tracee.
    const { data: facture, error: erreurFacture } = await admin
      .from("billing_invoices")
      .insert({
        tenant_id: payload.tenant_id,
        subscription_id: abonnement?.id ?? null,
        plan_id: plan.id,
        number: numero,
        status: "open",
        amount_cents: plan.price_cents,
        currency: devise,
        period_start: payload.period_start,
        period_end: payload.period_end,
        due_at: new Date(Date.now() + payload.due_days * 86_400_000).toISOString(),
      })
      .select("id")
      .maybeSingle();
    if (erreurFacture || !facture) {
      console.error("[mgs-admin] Billing invoice creation failed.", erreurFacture);
      return NextResponse.json({ error: "Facture non enregistrée." }, { status: 503 });
    }

    const { error: erreurLigne } = await admin.from("billing_invoice_lines").insert({
      invoice_id: facture.id,
      description: `Abonnement ${plan.name}`,
      quantity: 1,
      unit_price_cents: plan.price_cents,
      amount_cents: plan.price_cents,
    });
    if (erreurLigne) {
      console.error("[mgs-admin] Ligne de facture non enregistrée.", erreurLigne);
      return NextResponse.json({ error: "Détail de facture non enregistré." }, { status: 503 });
    }

    return NextResponse.json({ ok: true, id: facture.id, number: numero }, { status: 201 });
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
