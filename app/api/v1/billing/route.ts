import { NextResponse } from "next/server";
import { authenticateSite } from "@/lib/site-auth";
import { situationFacturation } from "@/lib/billing/provider";

// L'API boutique lit la facturation de son propre tenant. `authenticateSite`
// renvoie deja le client `service_role`, qui contourne la RLS : c'est le seul
// chemin d'acces, les tables etant-fermees a la cle anonyme.
export async function GET(request: Request) {
  const auth = await authenticateSite(request);
  if ("error" in auth) {
    return NextResponse.json({ error: auth.error }, { status: auth.status });
  }

  const { siteId, tenantId, supabase } = auth;

  const { data: site, error: erreurSite } = await supabase
    .from("sites")
    .select("id,name")
    .eq("id", siteId)
    .maybeSingle();

  if (erreurSite) {
    console.error("[mgs-api] Lecture du site impossible.", erreurSite);
    return NextResponse.json({ error: "Service momentanement indisponible" }, { status: 503 });
  }
  if (!site) {
    return NextResponse.json({ error: "Site introuvable" }, { status: 404 });
  }

  // Un espace cree avant la mise en place de la facturation ne doit pas voir
  // son espace client casser : on degrade proprement au lieu de renvoyer 500.
  const indisponible = {
    site_name: site.name,
    subscription: null,
    unpaid_invoices: [],
    domain: null,
    portal_url: null,
    can_pay_online: false,
    billing_available: false,
  };

  const { data: abonnements, error: erreurAbonnement } = await supabase
    .from("billing_subscriptions")
    .select(
      "id,status,provider,current_period_start,current_period_end,cancel_at_period_end,plan:billing_plans(code,name,price_cents,currency,billing_interval)",
    )
    .eq("tenant_id", tenantId)
    .maybeSingle();

  if (erreurAbonnement) {
    if (["42P01", "42703", "PGRST204"].includes(erreurAbonnement.code ?? "")) {
      return NextResponse.json(indisponible);
    }
    console.error("[mgs-api] Lecture de l'abonnement impossible.", erreurAbonnement);
    return NextResponse.json({ error: "Service momentanement indisponible" }, { status: 503 });
  }

  const { data: factures, error: erreurFactures } = await supabase
    .from("billing_invoices")
    .select("id,number,status,amount_cents,currency,issued_at,due_at,period_start,period_end")
    .eq("tenant_id", tenantId)
    .in("status", ["open", "uncollectible"])
    .order("due_at", { ascending: true });

  if (erreurFactures) {
    console.error("[mgs-api] Lecture des factures impossible.", erreurFactures);
    return NextResponse.json({ error: "Service momentanement indisponible" }, { status: 503 });
  }

  const situation = situationFacturation();

  return NextResponse.json({
    site_name: site.name,
    subscription: abonnements
      ? {
          id: abonnements.id,
          status: abonnements.status,
          provider: abonnements.provider,
          current_period_start: abonnements.current_period_start,
          current_period_end: abonnements.current_period_end,
          cancel_at_period_end: abonnements.cancel_at_period_end,
          plan: abonnements.plan,
        }
      : null,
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
