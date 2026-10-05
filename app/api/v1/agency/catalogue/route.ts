import { NextResponse } from "next/server";

import {
  construireReponseAgence,
  construireReponsePrestations,
} from "@/lib/agency-shared-contract";
import {
  lireAgence,
  lireOffres,
  lirePrestations,
  reponseIndisponible,
} from "@/lib/agency-service-couche";
import { authenticateSite } from "@/lib/site-auth";

/**
 * Catalogue public de l'agence, sans abonnement, demandes ni donnees de compte.
 * Les prestations sont limitees a l'espace rattache a la cle du site.
 */
export async function GET(request: Request) {
  const auth = await authenticateSite(request);
  if ("error" in auth) return NextResponse.json({ error: auth.error }, { status: auth.status });

  const [agence, offres, prestations] = await Promise.all([
    lireAgence(auth.supabase),
    lireOffres(auth.supabase),
    lirePrestations(auth.supabase, auth.tenantId),
  ]);

  if (!agence.ok) return reponseIndisponible(agence, "Identite de l'agence");
  if (!offres.ok) return reponseIndisponible(offres, "Offres de l'agence");
  if (!prestations.ok) return reponseIndisponible(prestations, "Catalogue des prestations");

  return NextResponse.json({
    offres: construireReponseAgence(agence.valeur, offres.valeur).offres,
    prestations: construireReponsePrestations(prestations.valeur).prestations,
  });
}
