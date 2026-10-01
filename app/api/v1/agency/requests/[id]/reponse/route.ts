import { NextResponse } from "next/server";

import { construireReponseDemandes, type LigneEvenement } from "@/lib/agency-shared-contract";
import {
  baseIncomplete,
  lireAbonnement,
  lireEvenements,
  reponseIndisponible,
} from "@/lib/agency-service-couche";
import { appliquerReponseClient } from "@/lib/agency-requests";
import { champsEnErreur, premierMessage, schemaReponseClient } from "@/lib/agency-validation";
import { authenticateSite } from "@/lib/site-auth";

/**
 * Reponse d'un client a une demande : il accepte son devis, ou il le refuse.
 *
 * Cette route rend au client le droit que `app/api/v1/agency/requests` lui
 * refuseait : jusqu'ici, un devis recu ne pouvait etre traite que par un agent.
 * Le client lisait « En attente du client » et n'avait aucun moyen d'y mettre
 * fin — il fallait qu'il Telephone, ce qui transforme une formalite en obstacle.
 *
 * L'authentification est celle de toute `/api/v1/agency/**` : la cle du site
 * resout l'espace, et la lecture porte sur l'espace ET sur la boutique. Une
 * demande d'une autre boutique du meme espace n'existe donc pas pour cet
 * appelant, et repond « Demande introuvable. » comme pour un identifiant
 * fabrique. La cle de site n'ouvre aucun acces au metier d'agent : ce n'est pas
 * `exigerEspaceAdmin`, et un client ne peut donc ni chiffrer, ni livrer, ni
 * encaisser quoi que ce soit.
 *
 * La transition, l'ecriture conditionnee a l'etat observe et le retour arriere
 * si le suivi echoue sont dans `appliquerReponseClient`, partagés avec
 * `appliquerActions`. Un client qui accepte et un agent qui accepte pour lui
 * aboutissent au meme statut et au meme evenement : personne ne peut les
 * distinguer dans le dossier, ce qui est le but.
 *
 * La reponse est serialisee par `construireReponseDemandes`, comme la liste des
 * demandes du client. La boutique recoit donc exactement la forme qu'elle sait
 * rendre : un client qui accepte un devis voit le meme objet qu'au rechargement
 * suivant.
 */

/** Identifiant d'URL : on ne laisse pas une chaine libre atteindre la base. */
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

export async function POST(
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

  const corps = await request.json().catch(() => null);
  const parsed = schemaReponseClient.safeParse(corps);
  if (!parsed.success) {
    return NextResponse.json(
      {
        error: premierMessage(parsed.error, "Vérifiez les informations saisies."),
        champs: champsEnErreur(parsed.error),
      },
      { status: 400 },
    );
  }

  const resultat = await appliquerReponseClient(
    supabase,
    tenantId,
    siteId,
    id,
    parsed.data.reponse,
    parsed.data.motif ?? null,
  );
  if (!resultat.ok) {
    return NextResponse.json({ error: resultat.message }, { status: resultat.statut });
  }

  // La reponse parle de la couverture par abonnement — « Inclus dans votre
  // abonnement », ou un prix — donc elle a besoin du meme abonnement que la
  // liste. Une base pas encore mise a jour ne doit pas la faire echouer : le
  // contrat assimile alors l'absence de couverture, et la boutique rendra la
  // demande sans mention de formule plutot que sans reponse du tout.
  const abonnement = await lireAbonnement(supabase, tenantId);
  if (!abonnement.ok && !baseIncomplete(abonnement)) {
    return reponseIndisponible(abonnement, "Abonnement de l'espace");
  }

  const historique = await lireEvenements(supabase, [resultat.demande.id]);
  if (!historique.lisible) {
    return NextResponse.json(
      { error: "Vos demandes sont momentanément indisponibles." },
      { status: 503 },
    );
  }

  const evenements: LigneEvenement[] = historique.parDemande.get(resultat.demande.id) ?? [];
  const maintenant = new Date().toISOString();

  return NextResponse.json(
    construireReponseDemandes(
      [resultat.demande],
      evenements,
      maintenant,
      abonnement.ok ? abonnement.valeur.abonnement : null,
    ),
  );
}