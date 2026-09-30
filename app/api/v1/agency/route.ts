import { NextResponse } from "next/server";

import {
  construireReponseAbonnement,
  construireReponseAgence,
  construireReponseDemandes,
  construireReponsePrestations,
  type LigneEvenement,
} from "@/lib/agency-shared-contract";
import {
  baseIncomplete,
  lireAbonnement,
  lireAgence,
  lireDemandes,
  lireEvenements,
  lireOffres,
  lirePrestations,
  reponseIndisponible,
} from "@/lib/agency-service-couche";
import { authenticateSite } from "@/lib/site-auth";

/**
 * L'agence, en une reponse.
 *
 * Royal Shop, FaseMode et la vitrine consomment ce point de sortie unique. Toute
 * la mise en forme vient de `agency-shared-contract.ts` : le nom de l'agence,
 * les libelles de statut, les prix, la disponibilite du bouton flottant et les
 * textes de date. Cette route n'ajoute aucun mot de sa propre main, sinon le
 * contrat evolving laisserait deriver les sites les uns apres les autres, et le
 * premier ecran non mis a jour afficherait un mot que les trois autres ne
 * montrent pas.
 *
 * Une seule lecture se degrade au lieu de couper la page : l'abonnement,
 * absent d'une base dont la facturation n'est pas installee. La reponse affiche
 * alors « Aucun abonnement », ce qui est vrai. Tout le reste repond 503 plutot
 * qu'une page a moitie remplie, y compris le suivi des demandes : un dossier
 * sans historique se lit comme un silence de l'agence, pas comme une panne
 * d'affichage, et le client viendrait relancer a la place de l'agent.
 */

export async function GET(request: Request) {
  const auth = await authenticateSite(request);
  if ("error" in auth) return NextResponse.json({ error: auth.error }, { status: auth.status });

  const { supabase, tenantId, siteId } = auth;
  // Un seul instant pour toute la reponse : « il y a 3 h » doit se dire pareil
  // sur les deux lignes d'une meme page.
  const maintenant = new Date().toISOString();

  const [agence, offres, prestations, demandes] = await Promise.all([
    lireAgence(supabase),
    lireOffres(supabase),
    lirePrestations(supabase, tenantId),
    lireDemandes(supabase, tenantId, siteId),
  ]);
  if (!agence.ok) return reponseIndisponible(agence, "Identité de l'agence");
  if (!offres.ok) return reponseIndisponible(offres, "Offres de l'agence");
  if (!prestations.ok) return reponseIndisponible(prestations, "Catalogue des prestations");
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
  const situation = abonnement.ok
    ? abonnement.valeur
    : { abonnement: null, plan: null };

  // Le contexte est passe ici, et c'est la seule raison de cette troisieme
  // lecture : sans lui, le contrat ne peut decider que de l'activation et du
  // numero, donc il cache le bouton sur une boutique qui a pourtant des
  // prestations publiees ou un abonnement actif. Le bouton doit apparaitre la
  // ou il peut vraiment servir, et disparaitre la ou il ne mènerait nulle part.
  const { identite, offres: offresAffichees } = construireReponseAgence(
    agence.valeur,
    offres.valeur,
    {
      prestations: prestations.valeur,
      abonnement: situation.abonnement,
      maintenant,
    },
  );

  return NextResponse.json({
    agence: {
      identite,
      // La configuration du bouton flottant, telle que le contrat l'a decidee :
      // `presenterIdentite` appelle `lireBoutonFlottant` puis
      // `presenterBoutonFlottant`, qui masque un bouton desactive ou sans
      // numero a appeler. Un bouton flottant sans cible est une promesse que le
      // site ne tient pas : cette disponibilite est decidee par le contrat, et
      // nulle part ailleurs, pour que les quatre sites l'affichent ou la cachent
      // ensemble.
      bouton_flottant: identite.bouton_flottant,
    },
    // Les seules prestations visibles par cet espace : les communes et les
    // siennes. Le filtre est dans la lecture, jamais apres.
    //
    // L'abonnement de l'espace est transmis pour que « Inclus dans votre
    // abonnement » soit dit par le contrat, qui verifie que la formule
    // souscrite est bien celle qui porte la prestation. Cette route lit deja cet
    // abonnement — le bouton flottant en depend — donc ne pas le transmettre ici
    // laisserait la meme reponse dire « rien n'est couvert » juste apres avoir
    // montre un bouton parce qu'il y a un abonnement.
    prestations: construireReponsePrestations(
      prestations.valeur,
      situation.abonnement,
      maintenant,
    ).prestations,
    offres: offresAffichees,
    abonnement: construireReponseAbonnement(
      situation.abonnement,
      situation.plan,
      maintenant,
    ).abonnement,
    demandes: construireReponseDemandes(
      demandes.valeur,
      evenements,
      maintenant,
      situation.abonnement,
    ).demandes,
  });
}
