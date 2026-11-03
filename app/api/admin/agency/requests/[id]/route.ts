import { NextResponse } from "next/server";
import { z } from "zod";

import {
  appliquerActions,
  chargerDemandeAgent,
  presenterDemandeAgent,
  exigerEspaceAdmin,
} from "@/lib/agency-requests";
import { lireEvenements } from "@/lib/agency-service-couche";
import { actionEngageUnMontant, premierMessage, schemaActions } from "@/lib/agency-validation";
import { exigerCodePersonnel, exigerReauthentification } from "@/lib/admin-step-up-http";

/**
 * Une demande, cote agence.
 *
 * Le `GET` sert au suivi : l'agent ouvre un dossier et l'historique arrive avec
 * lui, plutot que dans la liste entiere. La reponse garde la demande hors de
 * la portee de l'agent parfaitement invisible : meme reponse qu'un identifiant
 * fabrique, pour ne pas divulguer qu'elle existe ailleurs.
 *
 * Le `PATCH` fait avancer le dossier. Toutes les transitions passent par
 * `appliquerActions`, qui tient la table des transitions, ecrit l'evenement de
 * suivi correspondant et, pour `livrer`, demande l'avis de
 * `agency_demande_peut_etre_cloturee`. Cette route n'ecrit aucune regle : elle
 * ne peut donc pas en appliquer une differente par megarde.
 *
 * Le corps peut contenir `ids` : s'il y figure, il doit designer cette demande
 * et rien d'autre. Sans cette verification, un envoi de lot adresse a un
 * dossier modifierait plusieurs demandes sans que l'agent les voie.
 */

const identifiant = z.string().uuid("Identifiant de demande invalide.");

export async function GET(
  request: Request,
  context: { params: Promise<{ id: string }> },
) {
  const acces = await exigerEspaceAdmin(request, "agency.view");
  if (acces.reponse) return acces.reponse;
  const { agent } = acces;

  const { id } = await context.params;
  if (!identifiant.safeParse(id).success) {
    return NextResponse.json({ error: "Identifiant de demande invalide." }, { status: 400 });
  }

  const trouvee = await chargerDemandeAgent(agent, id);
  if (!trouvee.ok) {
    return NextResponse.json({ error: trouvee.message }, { status: trouvee.statut });
  }

  const historique = await lireEvenements(agent.supabase, [id]);
  if (!historique.lisible) {
    return NextResponse.json(
      { error: "Le suivi de la demande est momentanément indisponible." },
      { status: 503 },
    );
  }

  const evenements = historique.parDemande.get(id) ?? [];
  return NextResponse.json({
    demande: presenterDemandeAgent(trouvee.demande, evenements, trouvee.libelles),
    evenements,
  });
}

export async function PATCH(
  request: Request,
  context: { params: Promise<{ id: string }> },
) {
  const acces = await exigerEspaceAdmin(request, "agency.manage");
  if (acces.reponse) return acces.reponse;
  const { agent } = acces;

  const { id } = await context.params;
  if (!identifiant.safeParse(id).success) {
    return NextResponse.json({ error: "Identifiant de demande invalide." }, { status: 400 });
  }

  const parsed = schemaActions.safeParse(await request.json().catch(() => null));
  if (!parsed.success) {
    return NextResponse.json(
      { error: premierMessage(parsed.error, "Action invalide.") },
      { status: 400 },
    );
  }
  const { ids, ...charge } = parsed.data;
  if (ids && (ids.length !== 1 || ids[0] !== id)) {
    return NextResponse.json(
      { error: "La demande désignée par le corps ne correspond pas à l’adresse appelée." },
      { status: 400 },
    );
  }

  // Meme regle que la route de collection : seules les actions qui engagent un
  // montant demandent la confirmation recente.
  if (actionEngageUnMontant(charge.action)) {
    const reauthentification = await exigerReauthentification(request, agent.email);
    if (reauthentification) return reauthentification;
  } else {
    const confirmation = await exigerCodePersonnel(request, agent.email);
    if (confirmation) return confirmation;
  }

  const resultat = await appliquerActions(agent, charge, [id]);
  if (!resultat.ok) {
    return NextResponse.json({ error: resultat.message }, { status: resultat.statut });
  }

  // L'action a reussi : la reponse se fait meme si l'historique ne se relit
  // pas, sinon l'agent croirait avoir perdu son action. La demande est alors
  // renvoyee sans son suivi, que la lecture suivante rendra complet.
  const historique = await lireEvenements(agent.supabase, [id]);
  return NextResponse.json({
    demande: presenterDemandeAgent(
      resultat.demandes[0],
      historique.parDemande.get(id) ?? [],
    ),
  });
}
