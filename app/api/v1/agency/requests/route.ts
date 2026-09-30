import { NextResponse } from "next/server";

import {
  construireReponseCreationDemande,
  construireReponseDemandes,
  estPrestationCouverte,
  COLONNES_DEMANDE,
  type LigneDemande,
  type LigneEvenement,
} from "@/lib/agency-shared-contract";
import {
  baseIncomplete,
  completerDemande,
  lireAbonnement,
  lireDemandes,
  lireEvenements,
  lirePrestation,
  reponseIndisponible,
} from "@/lib/agency-service-couche";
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
 * `site_id` aurait ete perdu n'apparaisse pas ailleurs. Une demande d'un espace
 * concurrent n'est pas « introuvable » pour une raison technique, elle n'existe
 * pas pour cet appelant.
 *
 * Cote ecriture, l'evenement d'ouverture n'est pas ecrit par cette route : le
 * trigger de la base l'ecrit dans la meme transaction que la demande, donc une
 * demande enregistree a toujours son premier evenement, et jamais deux.
 *
 * La lecture de l'abonnement sert ici a une seule chose : dire si une demande
 * est couverte par la formule que l'espace paie reellement. C'est la regle du
 * contrat, qui exige que la formule souscrite soit celle qui porte la
 * prestation. Sans cette lecture, une demande enregistree comme couverte — parce
 * qu'elle l'etait au moment de la creation — reapparaitrait sans couverture,
 * et la boutique afficherait un prix que l'agent n'encaisse pas.
 */

export async function GET(request: Request) {
  const auth = await authenticateSite(request);
  if ("error" in auth) return NextResponse.json({ error: auth.error }, { status: auth.status });

  const { supabase, tenantId, siteId } = auth;
  const maintenant = new Date().toISOString();

  const demandes = await lireDemandes(supabase, tenantId, siteId);
  if (!demandes.ok) {
    return reponseIndisponible(
      demandes,
      "Demandes de l'espace",
      "Vos demandes sont momentanément indisponibles.",
    );
  }

  const historique = await lireEvenements(
    supabase,
    demandes.valeur.map((demande) => demande.id),
  );
  if (!historique.lisible) {
    return NextResponse.json(
      { error: "Vos demandes sont momentanément indisponibles." },
      { status: 503 },
    );
  }

  const evenements: LigneEvenement[] = [...historique.parDemande.values()].flat();

  const abonnement = await lireAbonnement(supabase, tenantId);
  if (!abonnement.ok && !baseIncomplete(abonnement)) {
    return reponseIndisponible(abonnement, "Abonnement de l'espace");
  }

  return NextResponse.json(
    construireReponseDemandes(
      demandes.valeur,
      evenements,
      maintenant,
      abonnement.ok ? abonnement.valeur.abonnement : null,
    ),
  );
}

export async function POST(request: Request) {
  const auth = await authenticateSite(request);
  if ("error" in auth) return NextResponse.json({ error: auth.error }, { status: auth.status });

  const { supabase, tenantId, siteId } = auth;
  const maintenant = new Date().toISOString();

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

  // La prestation est relue dans le catalogue de l'espace, jamais ailleurs :
  // une prestation reservee a un autre espace n'est pas « introuvable » pour une
  // raison technique, elle n'est pas proposee. Une prestation inconnue et une
  // prestation retiree de la vente sont deux refus distincts : la seconde se
  // dit, sinon le client croit a une erreur de saisie et retente indefiniment.
  const prestation = await lirePrestation(supabase, tenantId, saisie.service_id);
  if (!prestation.ok) return reponseIndisponible(prestation, "Catalogue des prestations");
  const service = prestation.valeur;
  if (!service) {
    return NextResponse.json(
      { error: "Cette prestation n’existe pas. Choisissez une prestation proposée." },
      { status: 404 },
    );
  }
  if (!service.is_active) {
    return NextResponse.json(
      {
        error: `La prestation « ${service.title} » n’est plus proposée. Choisissez-en une autre.`,
      },
      { status: 409 },
    );
  }

  // Couverture par abonnement : une prestation rattachee a une formule
  // (`billing_plan_id`) est deja incluse pour un espace abonne. La demande est
  // alors enregistree sans montant a encaisser, donc l'agent ne chiffre pas un
  // client qui paie deja, et le client lit « Inclus dans votre abonnement » sur
  // la reponse, grace a `demande.service.couverture_libelle`.
  //
  // Couvrir la demande ne tranche pas a la place de l'agent : il reste seul
  // juge de l'appartenance reelle au plan, et peut chiffrer la demande s'il
  // estime qu'elle n'y relevait pas. L'API fait seulement en sorte qu'un client
  // qui paie deja ne soit pas chiffre par defaut.
  //
  // Une facturation illisible fait echouer la creation plutot que de creer une
  // demande payante pour un abonne : se tromper ici se voit sur la facture du
  // client, pas seulement a l'ecran.
  const abonnement = await lireAbonnement(supabase, tenantId);
  if (!abonnement.ok && !baseIncomplete(abonnement)) {
    return reponseIndisponible(abonnement, "Abonnement de l'espace");
  }
  const situation = abonnement.ok ? abonnement.valeur : { abonnement: null, plan: null };
  // La regle est celle du contrat, et elle est plus stricte qu'un simple
  // « cette prestation a une formule de rattachement et l'espace est abonne ».
  // Elle exige que la formule SOUSCRITE soit celle qui porte la prestation.
  // Sans cette egalite, un abonne d'une formule d'entree qui demande une
  // prestation d'une formule premium se voyait encaisser 0 et sa demande
  // enregistree comme couverte : l'agence perdait le montant sans l'avoir
  // decide, et la promesse « Inclus dans votre abonnement » n'etait pas la
  // sienne. Le contrat expose cette regle pour une seule decision, et c'est ici
  // que l'argent se joue.
  const couverte = estPrestationCouverte(service, situation.abonnement, maintenant);

  // `service_libelle` et `service_code` ne sont pas fournis ici : la migration
  // 202609290017 en recopie la valeur au moment de l'insertion, et une valeur
  // saisie ici serait ecrasee sans que rien ne le dise.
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
      currency: service.currency,
      ...(couverte ? { quoted_price_cents: 0 } : {}),
    })
    .select(COLONNES_DEMANDE)
    .single();
  if (erreurInsertion || !creee) {
    console.error("[mgs-api] Demande non enregistrée.", erreurInsertion?.message);
    return NextResponse.json(
      { error: "Votre demande n’a pas pu être enregistrée. Réessayez dans un instant." },
      { status: 503 },
    );
  }

  const enregistree = await completerDemande(
    supabase,
    tenantId,
    creee as unknown as LigneDemande,
  );
  if (!enregistree.ok) return reponseIndisponible(enregistree, "Demande enregistrée");

  // L'historique est relu pour que la boutique recoive sa demande avec le meme
  // suivi qu'elle relira ensuite. Un historique illisible ici n'annule rien : la
  // demande existe, et la prochaine lecture la rendra complete.
  const historique = await lireEvenements(supabase, [enregistree.valeur.id]);

  return NextResponse.json(
    construireReponseCreationDemande(
      enregistree.valeur,
      historique.lisible ? (historique.parDemande.get(enregistree.valeur.id) ?? []) : [],
      maintenant,
      // L'abonnement est transmis pour que la reponse dise la MEME chose que la
      // ligne enregistree : une demande creee comme couverte doit etre lue
      // comme couverte. Sinon la boutique affiche un prix alors que l'agent
      // ne facturera rien, et c'est le client qui subit l'ecart.
      situation.abonnement,
    ),
    { status: 201 },
  );
}
