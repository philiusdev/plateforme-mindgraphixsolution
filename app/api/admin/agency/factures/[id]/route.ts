import { NextResponse } from "next/server";
import { z } from "zod";

import { encaisserFacture, exigerEspaceAdmin } from "@/lib/agency-facturation";
import { exigerReauthentification } from "@/lib/admin-step-up-http";
import { journaliserAction } from "@/lib/admin-journal";
import { getAdminClient } from "@/lib/supabase-admin";

/**
 * Enregistre l'encaissement d'une facture de prestation.
 *
 * La facture et la demande bougent dans la meme transaction. C'est ce qui
 * distingue une facture payee d'une facture dont le paiement a ete note par
 * erreur : sans le lien, un arret de comptes peut afficher une facture payee
 * alors que la demande est encore ouverte.
 */

const identifiant = z.string().uuid("Identifiant de facture invalide.");

export async function PATCH(request: Request, context: { params: Promise<{ id: string }> }) {
  const acces = await exigerEspaceAdmin(request, "billing.manage");
  if (acces.reponse) return acces.reponse;
  const { agent } = acces;

  // Encaisser une facture est une ecriture comptable. Une session volee ne doit
  // pas pouvoir la marquer payee sans le code recu par e-mail.
  const reauthentification = await exigerReauthentification(request, agent.email);
  if (reauthentification) return reauthentification;

  const { id } = await context.params;
  if (!identifiant.safeParse(id).success) {
    return NextResponse.json({ error: "Identifiant de facture invalide." }, { status: 400 });
  }

  const { data: facture, error: erreurFacture } = await agent.supabase
    .from("agency_invoices")
    .select("id, tenant_id")
    .eq("id", id)
    .maybeSingle();
  if (erreurFacture) {
    return NextResponse.json({ error: "La facture est momentanément indisponible." }, { status: 503 });
  }
  if (!facture) return NextResponse.json({ error: "Facture introuvable." }, { status: 404 });
  if (agent.portee !== null && !agent.portee.includes(facture.tenant_id)) {
    return NextResponse.json({ error: "Facture introuvable." }, { status: 404 });
  }

  const resultat = await encaisserFacture(agent, id);
  if (!resultat.ok) {
    return NextResponse.json({ error: resultat.message }, { status: resultat.statut });
  }

  // L'encaissement est l'ecriture comptable la plus sensible de la chaine : la
  // trace nomme l'auteur, l'espace et la facture, sans quoi un arret de comptes
  // ne peut pas distinguer un reglement d'une correction faite plus tard.
  await journaliserAction(getAdminClient(), agent.email, {
    action: "facture_encaissee",
    cible: "agency_invoices",
    cible_id: id,
    avant: { status: "emise" },
    apres: { status: "payee" },
    detail: { tenant_id: facture.tenant_id },
  });

  return NextResponse.json({ facture: { id, status: "payee" } });
}
