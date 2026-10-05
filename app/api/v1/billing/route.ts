import { NextResponse } from "next/server";
import { lireCaracteristiques, type LignePlan } from "@/lib/agency-shared-contract";
import { authenticateSite } from "@/lib/site-auth";
import { situationFacturation } from "@/lib/billing/provider";

// L'API boutique lit la facturation de son propre tenant. `authenticateSite`
// renvoie deja le client `service_role`, qui contourne la RLS : c'est le seul
// chemin d'acces, les tables etant-fermees a la cle anonyme.
export async function GET(request: Request) {
  const auth = await authenticateSite(request, { autoriserFacturation: true });
  if ("error" in auth) {
    return NextResponse.json({ error: auth.error }, { status: auth.status });
  }

  const { siteId, tenantId, supabase } = auth;

  const { data: site, error: erreurSite } = await supabase
    .from("sites")
    .select("id,name,site_type")
    .eq("id", siteId)
    .maybeSingle();

  if (erreurSite) {
    console.error("[mgs-api] Lecture du site impossible.", erreurSite);
    return NextResponse.json({ error: "Service momentanement indisponible" }, { status: 503 });
  }
  if (!site) {
    return NextResponse.json({ error: "Site introuvable" }, { status: 404 });
  }

  const { data: tenantSites, error: erreurTypes } = await supabase
    .from("sites")
    .select("site_type")
    .eq("tenant_id", tenantId);
  if (erreurTypes || !tenantSites?.length) {
    console.error("[mgs-api] Types des sites du client illisibles.", erreurTypes?.message);
    return NextResponse.json({ error: "Service momentanement indisponible" }, { status: 503 });
  }
  const typesClient = [...new Set(tenantSites.map((ligne) => ligne.site_type))];

  // Un espace cree avant la mise en place de la facturation ne doit pas voir
  // son espace client casser : on degrade proprement au lieu de renvoyer 500.
  const indisponible = {
    site_name: site.name,
    site_type: site.site_type,
    subscription: null,
    plans: [],
    plans_truncated: false,
    unpaid_invoices: [],
    domain: null,
    portal_url: null,
    can_pay_online: false,
    payment_endpoint: "/api/v1/billing/paiement",
    billing_message: "La facturation n’est pas encore disponible pour cet espace.",
    billing_available: false,
  };

  const [lectureAbonnement, lectureForfaits, lectureFactures] = await Promise.all([
    supabase
      .from("billing_subscriptions")
      .select(
        "id,status,provider,current_period_start,current_period_end,cancel_at_period_end,plan:billing_plans(id,code,name,description,setup_price_cents,price_cents,currency,billing_interval,features,trial_days,is_active,sort_order,created_at,compatible_site_types)",
      )
      .eq("tenant_id", tenantId)
      .maybeSingle(),
    supabase
      .from("billing_plans")
      .select("id,code,name,description,setup_price_cents,price_cents,currency,billing_interval,features,trial_days,is_active,sort_order,created_at,compatible_site_types")
      .eq("is_active", true)
      .contains("compatible_site_types", typesClient)
      .order("sort_order", { ascending: true })
      .order("code", { ascending: true })
      .limit(101),
    supabase
      .from("billing_invoices")
      .select("id,number,status,amount_cents,currency,issued_at,due_at,period_start,period_end")
      .eq("tenant_id", tenantId)
      .in("status", ["open", "uncollectible"])
      .order("due_at", { ascending: true }),
  ]);

  const erreurSchema = [lectureAbonnement.error, lectureForfaits.error, lectureFactures.error].find(
    (erreur) => erreur && ["42P01", "42703", "PGRST204"].includes(erreur.code ?? ""),
  );
  if (erreurSchema) return NextResponse.json(indisponible);

  if (lectureAbonnement.error) {
    console.error("[mgs-api] Lecture de l'abonnement impossible.", lectureAbonnement.error.message);
    return NextResponse.json({ error: "Service momentanement indisponible" }, { status: 503 });
  }
  if (lectureForfaits.error) {
    console.error("[mgs-api] Catalogue de forfaits illisible.", lectureForfaits.error.message);
    return NextResponse.json({ error: "Service momentanement indisponible" }, { status: 503 });
  }
  if (lectureFactures.error) {
    console.error("[mgs-api] Lecture des factures impossible.", lectureFactures.error.message);
    return NextResponse.json({ error: "Service momentanement indisponible" }, { status: 503 });
  }

  const abonnements = lectureAbonnement.data;
  const forfaitsBruts = lectureForfaits.data;
  const factures = lectureFactures.data;

  const forfaitsLus = Array.isArray(forfaitsBruts) ? forfaitsBruts : [];
  const plans_truncated = forfaitsLus.length > 100;
  const plans = forfaitsLus.slice(0, 100).map((brut) => {
    const plan = brut as unknown as LignePlan;
    return {
      id: plan.id,
      code: plan.code,
      name: plan.name,
      description: plan.description,
      setup_price_cents: plan.setup_price_cents ?? null,
      price_cents: plan.price_cents,
      currency: plan.currency,
      billing_interval: plan.billing_interval,
      features: lireCaracteristiques(plan),
      trial_days: plan.trial_days,
      compatible_site_types: plan.compatible_site_types,
    };
  });

  const situation = situationFacturation();

  return NextResponse.json({
    site_name: site.name,
    site_type: site.site_type,
    subscription: abonnements
      ? (() => {
          const planBrut = Array.isArray(abonnements.plan) ? abonnements.plan[0] : abonnements.plan;
          const plan = planBrut as unknown as (LignePlan & { id: string }) | null;
          return {
            id: abonnements.id,
            status: abonnements.status,
            provider: abonnements.provider,
            current_period_start: abonnements.current_period_start,
            current_period_end: abonnements.current_period_end,
            cancel_at_period_end: abonnements.cancel_at_period_end,
            plan: plan
              ? {
                  id: plan.id,
                  code: plan.code,
                  name: plan.name,
                  description: plan.description,
                  setup_price_cents: plan.setup_price_cents ?? null,
                  price_cents: plan.price_cents,
                  currency: plan.currency,
                  billing_interval: plan.billing_interval,
                  features: lireCaracteristiques(plan),
                  trial_days: plan.trial_days,
                  compatible_site_types: plan.compatible_site_types,
                }
              : null,
          };
        })()
      : null,
    plans,
    plans_truncated,
    unpaid_invoices: factures ?? [],
    // Un portail de self-service n'existe pas sans prestataire. On renvoie
    // explicitement que le paiement est manuel plutot qu'un lien mort.
    portal_url: null,
    // Le paiement en ligne n'existe que si un prestataire complet est branche :
    // `can_pay_online` ne doit jamais promettre un paiement que le systeme ne
    // peut ni encaisser ni constater.
    can_pay_online: situation.configure,
    payment_endpoint: "/api/v1/billing/paiement",
    billing_available: true,
    billing_message: situation.message,
  });
}
