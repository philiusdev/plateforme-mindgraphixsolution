import { NextResponse } from "next/server";
import { z } from "zod";

import {
  emettreFacture,
  exigerEspaceAdmin,
  montantLisible,
} from "@/lib/agency-facturation";
import { exigerReauthentification } from "@/lib/admin-step-up-http";
import { journaliserAction } from "@/lib/admin-journal";
import { getAdminClient } from "@/lib/supabase-admin";

/**
 * Emet la facture d'un contrat signe.
 *
 * Le montant n'est pas demande : il vient du devis accepte, via le contrat. Une
 * facture saisie a la main depuis cette route serait une troisieme saisie d'un
 * montant que deux autres ecrivent deja, et c'est la que les ecarts naissent.
 */

const identifiant = z.string().uuid("Identifiant de contrat invalide.");
const schema = z.object({
  jours_echeance: z.number().int().min(0).max(365).default(15),
});

export async function POST(request: Request, context: { params: Promise<{ id: string }> }) {
  const acces = await exigerEspaceAdmin(request, "billing.manage");
  if (acces.reponse) return acces.reponse;
  const { agent } = acces;

  // Emettre une facture engage le client : une session volee ne doit pas
  // pouvoir la creer sans le code recu par e-mail. La garde passe apres
  // l'acces, pour que le refus d'identite reste un 401.
  const reauthentification = await exigerReauthentification(request, agent.email);
  if (reauthentification) return reauthentification;

  const { id } = await context.params;
  if (!identifiant.safeParse(id).success) {
    return NextResponse.json({ error: "Identifiant de contrat invalide." }, { status: 400 });
  }

  const parsed = schema.safeParse(await request.json().catch(() => ({})));
  if (!parsed.success) {
    return NextResponse.json(
      { error: parsed.error.issues[0]?.message ?? "Paramètres invalides." },
      { status: 400 },
    );
  }

  const { data: contrat, error: erreurContrat } = await agent.supabase
    .from("agency_contracts")
    .select("id, tenant_id")
    .eq("id", id)
    .maybeSingle();
  if (erreurContrat) {
    return NextResponse.json({ error: "Le contrat est momentanément indisponible." }, { status: 503 });
  }
  if (!contrat) return NextResponse.json({ error: "Contrat introuvable." }, { status: 404 });
  if (agent.portee !== null && !agent.portee.includes(contrat.tenant_id)) {
    return NextResponse.json({ error: "Contrat introuvable." }, { status: 404 });
  }

  const resultat = await emettreFacture(agent, id, parsed.data.jours_echeance);
  if (!resultat.ok) {
    return NextResponse.json({ error: resultat.message }, { status: resultat.statut });
  }

  await journaliserAction(getAdminClient(), agent.email, {
    action: "facture_emise",
    cible: "agency_invoices",
    cible_id: resultat.facture.id,
    avant: null,
    apres: {
      number: resultat.facture.number,
      status: resultat.facture.status,
      total_cents: resultat.facture.total_cents,
      currency: resultat.facture.currency,
    },
    detail: { contract_id: id, jours_echeance: parsed.data.jours_echeance },
  });

  return NextResponse.json(
    {
      facture: {
        ...resultat.facture,
        total_lisible: montantLisible(resultat.facture.total_cents, resultat.facture.currency),
      },
    },
    { status: 201 },
  );
}
