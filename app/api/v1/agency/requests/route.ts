import { NextResponse } from "next/server";

import {
  COLONNES_DEMANDE,
  lireEvenements,
  presenterDemandeClient,
  type LigneDemande,
} from "@/lib/agency-requests";
import {
  champsEnErreur,
  premierMessage,
  schemaDemande,
  type Demande,
} from "@/lib/agency-validation";
import { authenticateSite } from "@/lib/site-auth";

/**
 * Demandes de prestation d'une boutique.
 *
 * L'authentification est celle de toute `/api/v1/agency/**` : la cle du site
 * (`x-site-key` + secret) resout l'espace, et c'est cet espace qui borne les
 * lectures. Une boutique voit ses propres demandes, jamais celles d'une autre :
 * le filtre porte sur le site **et** sur l'espace, pour qu'une ligne dont le
 * `site_id` aurait ete perdu n'apparaisse pas ailleurs.
 *
 * Cote ecriture, l'evenement d'ouverture n'est pas ecrit par cette route : le
 * trigger de la base l'ecrit dans la meme transaction que la demande, donc une
 * demande enregistree a toujours son premier evenement, et jamais deux.
 */

const TAILLE_PAGE = 50;

export async function GET(request: Request) {
  const auth = await authenticateSite(request);
  if ("error" in auth) return NextResponse.json({ error: auth.error }, { status: auth.status });

  const { supabase, siteId, tenantId } = auth;
  const { data, error } = await supabase
    .from("agency_requests")
    .select(COLONNES_DEMANDE)
    .eq("tenant_id", tenantId)
    .eq("site_id", siteId)
    .order("created_at", { ascending: false })
    .limit(TAILLE_PAGE);
  if (error) {
    console.error("[mgs-agence] Demandes illisibles.", error.message);
    return NextResponse.json(
      { error: "Vos demandes sont momentanément indisponibles." },
      { status: 503 },
    );
  }

  const demandes = (data ?? []) as unknown as LigneDemande[];
  const historique = await lireEvenements(supabase, demandes.map((demande) => demande.id));
  if (!historique.lisible) {
    return NextResponse.json(
      { error: "Vos demandes sont momentanément indisponibles." },
      { status: 503 },
    );
  }

  return NextResponse.json({
    demandes: demandes.map((demande) =>
      presenterDemandeClient(demande, historique.parDemande.get(demande.id) ?? []),
    ),
  });
}

export async function POST(request: Request) {
  const auth = await authenticateSite(request);
  if ("error" in auth) return NextResponse.json({ error: auth.error }, { status: auth.status });

  const { supabase, siteId, tenantId } = auth;

  const corps = await request.json().catch(() => null);
  const parsed = schemaDemande.safeParse(corps);
  if (!parsed.success) {
    return NextResponse.json(
      {
        error: premierMessage(parsed.error, "Vérifiez les informations saisies."),
        champs: champsEnErreur(parsed.error),
      },
      { status: 400 },
    );
  }
  const saisie: Demande = parsed.data;

  // La prestation est relue dans le catalogue de l'espace de la boutique. Une
  // prestation inconnue et une prestation retiree de la vente sont deux refus
  // distincts : la seconde se dit, sinon le client croit a une erreur de saisie
  // et retente indefiniment.
  const { data: service, error: erreurService } = await supabase
    .from("agency_services")
    .select("id,code,title,is_active")
    .eq("id", saisie.service_id)
    .eq("tenant_id", tenantId)
    .maybeSingle();
  if (erreurService) {
    console.error("[mgs-agence] Catalogue des prestations illisible.", erreurService.message);
    return NextResponse.json(
      { error: "Service momentanément indisponible." },
      { status: 503 },
    );
  }
  if (!service) {
    return NextResponse.json(
      { error: "Cette prestation n’existe pas. Choisissez une prestation proposée." },
      { status: 404 },
    );
  }
  if (!service.is_active) {
    return NextResponse.json(
      { error: `La prestation « ${service.title} » n’est plus proposée. Choisissez-en une autre.` },
      { status: 409 },
    );
  }

  const { data: creee, error: erreurInsertion } = await supabase
    .from("agency_requests")
    .insert({
      tenant_id: tenantId,
      site_id: siteId,
      service_id: service.id,
      requester_name: saisie.requester_name,
      requester_email: saisie.requester_email,
      requester_phone: saisie.requester_phone ?? null,
      subject: saisie.subject,
      description: saisie.description,
    })
    .select(COLONNES_DEMANDE)
    .single();
  if (erreurInsertion || !creee) {
    console.error("[mgs-agence] Demande non enregistrée.", erreurInsertion?.message);
    return NextResponse.json(
      { error: "Votre demande n’a pas pu être enregistrée. Réessayez dans un instant." },
      { status: 503 },
    );
  }

  const demande = creee as unknown as LigneDemande;

  // L'historique est relu pour que la boutique recoive sa demande avec le
  // meme suivi qu'elle relira ensuite. Un historique illisible ici n'annule
  // rien : la demande existe, et la prochaine lecture la rendra complete.
  const historique = await lireEvenements(supabase, [demande.id]);

  return NextResponse.json(
    {
      demande: presenterDemandeClient(demande, historique.parDemande.get(demande.id) ?? []),
      message: "Votre demande a bien été envoyée. L’agence vous répond avec un devis.",
    },
    { status: 201 },
  );
}
