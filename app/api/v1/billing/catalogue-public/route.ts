import { NextResponse } from "next/server";

import { getAdminClient } from "@/lib/supabase-admin";

const TAILLE_CATALOGUE_MAX = 100;
const TYPES_SITE_PUBLICS = ["boutique", "vitrine"];

/**
 * Catalogue public des prix de creation et d'entretien.
 *
 * Seules les formules actives avec un prix de creation et compatibles avec les
 * sites publics sont exposees. Aucun abonnement, facture ou tenant n'est lu.
 */
export const dynamic = "force-dynamic";

export async function GET() {
  const supabase = getAdminClient();
  const { data, error } = await supabase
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
    return NextResponse.json(
      { error: "Catalogue momentanement indisponible" },
      { status: 503, headers: { "Cache-Control": "no-store" } },
    );
  }

  const lignes = Array.isArray(data) ? data : [];
  return NextResponse.json(
    {
      plans: lignes.slice(0, TAILLE_CATALOGUE_MAX),
      plans_truncated: lignes.length > TAILLE_CATALOGUE_MAX,
    },
    { headers: { "Cache-Control": "public, s-maxage=60, stale-while-revalidate=300" } },
  );
}
