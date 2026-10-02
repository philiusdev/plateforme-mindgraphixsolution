import { NextResponse } from "next/server";

import { authenticateSite } from "@/lib/site-auth";

/** Identifiant d'URL : seule une UUID peut atteindre la base. */
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

/**
 * Devis d'une demande, cote client.
 *
 * Le client doit pouvoir lire les lignes, les quantites et le total avant
 * d'accepter. La migration a deja tout ce qu'il faut : `agency_quotes` et
 * `agency_quote_items`. Ce qui manquait, c'est une porte client (authentifiee
 * par cle de site, bornee a son espace/boutique).
 */
export async function GET(
  request: Request,
  contexte: { params: Promise<{ id: string }> },
) {
  const auth = await authenticateSite(request);
  if ("error" in auth) return NextResponse.json({ error: auth.error }, { status: auth.status });

  const { supabase, tenantId, siteId } = auth;
  const { id } = await contexte.params;

  if (!UUID.test(id)) {
    return NextResponse.json({ error: "Demande introuvable." }, { status: 404 });
  }

  const { data: demande, error: erreurDemande } = await supabase
    .from("agency_requests")
    .select("id,tenant_id,site_id,status,quoted_price_cents,currency")
    .eq("id", id)
    .eq("tenant_id", tenantId)
    .eq("site_id", siteId)
    .maybeSingle();

  if (erreurDemande) {
    console.error("[mgs-api] Demande illisible.", erreurDemande.message);
    return NextResponse.json(
      { error: "Votre demande est momentanément indisponible." },
      { status: 503 },
    );
  }
  if (!demande) {
    return NextResponse.json({ error: "Demande introuvable." }, { status: 404 });
  }

  // Un devis n'existe que s'il a ete envoye. C'est la seule porte d'acces
  // logique pour un client : s'il est encore brouillon, l'agence ne l'a pas
  // propose.
  const { data: devis, error: erreurDevis } = await supabase
    .from("agency_quotes")
    .select("id,number,status,total_cents,currency,valid_until,issued_at,notes,declined_reason")
    .eq("request_id", demande.id)
    .eq("status", "envoye")
    .maybeSingle();

  if (erreurDevis) {
    console.error("[mgs-api] Devis illisible.", erreurDevis.message);
    return NextResponse.json(
      { error: "Ce devis est momentanément indisponible." },
      { status: 503 },
    );
  }
  if (!devis) {
    return NextResponse.json({ error: "Aucun devis disponible pour cette demande." }, { status: 404 });
  }

  const { data: lignes, error: erreurLignes } = await supabase
    .from("agency_quote_items")
    .select("id,label,quantity,unit_price_cents,amount_cents")
    .eq("quote_id", devis.id)
    .order("sort_order", { ascending: true });

  if (erreurLignes) {
    console.error("[mgs-api] Lignes de devis illisibles.", erreurLignes.message);
    return NextResponse.json(
      { error: "Les lignes de ce devis sont momentanément indisponibles." },
      { status: 503 },
    );
  }

  return NextResponse.json({ devis, lignes: lignes ?? [] });
}