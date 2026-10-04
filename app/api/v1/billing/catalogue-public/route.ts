import { NextResponse } from "next/server";

import { authenticateSite } from "@/lib/site-auth";

const TAILLE_CATALOGUE_MAX = 100;
const TYPES_SITE_PUBLICS = ["boutique", "vitrine"];

/**
 * Catalogue public des prix de creation et d'entretien.
 *
 * Le site agence ne doit pas emprunter le catalogue prive d'un client : cette
 * route ne renvoie que les formules explicitement publiees avec un prix unique
 * de creation, jamais d'abonnement, de facture ou de donnee de tenant.
 */
export async function GET(request: Request) {
  const auth = await authenticateSite(request);
  if ("error" in auth) {
    return NextResponse.json({ error: auth.error }, { status: auth.status });
  }

  const { data, error } = await auth.supabase
    .from("billing_plans")
    .select(
      "id,code,name,description,setup_price_cents,price_cents,currency,billing_interval,features,compatible_site_types",
    )
    .eq("is_active", true)
    .not("setup_price_cents", "is", null)
    .eq("billing_interval", "month")
    .overlaps("compatible_site_types", TYPES_SITE_PUBLICS)
    .order("sort_order", { ascending: true })
    .order("code", { ascending: true })
    .limit(TAILLE_CATALOGUE_MAX + 1);

  if (error) {
    console.error("[mgs-api] Catalogue public des tarifs illisible.", error.message);
    return NextResponse.json({ error: "Catalogue momentanement indisponible" }, { status: 503 });
  }

  const lignes = Array.isArray(data) ? data : [];
  return NextResponse.json({
    plans: lignes.slice(0, TAILLE_CATALOGUE_MAX),
    plans_truncated: lignes.length > TAILLE_CATALOGUE_MAX,
  });
}
