import { NextResponse } from "next/server";
import { z } from "zod";

import {
  deciderDevis,
  envoyerDevis,
  exigerEspaceAdmin,
  lireDevis,
  montantLisible,
} from "@/lib/agency-facturation";
import { exigerReauthentification } from "@/lib/admin-step-up-http";
import { journaliserAction } from "@/lib/admin-journal";
import { getAdminClient } from "@/lib/supabase-admin";

/**
 * Un devis precis, cote agence.
 *
 * `GET` ouvre le dossier : le devis, ses lignes, et ce qu'il a produit — un
 * contrat s'il a ete accepte, une facture si le contrat a ete facture. Un agent
 * qui devrait se rendre dans un autre écran pour savoir si une prestation est
 * deja facturee ne pilote pas.
 *
 * `PATCH` envoie le devis. C'est le seul changement d'etat accessible ici, et
 * volontairement : un devis envoye ne peut plus changer de montant, donc la
 * seule decision qui reste a prendre avant l'envoi est celle-ci.
 */

const identifiant = z.string().uuid("Identifiant de devis invalide.");

const schemaDecision = z.object({
  accepte: z.boolean(),
  signataire: z.string().trim().min(1).max(120).nullish(),
  motif: z.string().trim().max(1000).nullish(),
});

export async function GET(request: Request, context: { params: Promise<{ id: string }> }) {
  const acces = await exigerEspaceAdmin(request, "agency.view");
  if (acces.reponse) return acces.reponse;
  const { agent } = acces;

  const { id } = await context.params;
  if (!identifiant.safeParse(id).success) {
    return NextResponse.json({ error: "Identifiant de devis invalide." }, { status: 400 });
  }

  const devis = await lireDevis(agent, id);
  if (!devis.ok) return NextResponse.json({ error: devis.message }, { status: devis.statut });

  if (agent.portee !== null && !agent.portee.includes(devis.devis.tenant_id)) {
    return NextResponse.json({ error: "Devis introuvable." }, { status: 404 });
  }

  // Le contrat et la facture se lient au devis ; les demander ici evite a l'agent
  // de savoir par coeur qu'un devis produit un contrat qui produit une facture.
  const colonnesContrat = "id,tenant_id,quote_id,request_id,number,status,signed_by_name,signed_at";
  const colonnesFacture = "id,tenant_id,contract_id,request_id,billing_invoice_id,number,status,currency,total_cents,issued_at,due_at,paid_at";
  const [
    { data: contrat, error: erreurContrat },
    { data: factures, error: erreurFactures },
  ] = await Promise.all([
    agent.supabase
      .from("agency_contracts")
      .select(colonnesContrat)
      .eq("quote_id", id)
      .maybeSingle(),
    agent.supabase
      .from("agency_invoices")
      .select(colonnesFacture)
      .eq("request_id", devis.devis.request_id)
      .order("issued_at", { ascending: false }),
  ]);
  if (erreurContrat || erreurFactures) {
    if (erreurContrat) {
      console.error("[mgs-agence] Contrat du devis illisible.", erreurContrat.message);
    }
    if (erreurFactures) {
      console.error("[mgs-agence] Factures du devis illisibles.", erreurFactures.message);
    }
    return NextResponse.json(
      { error: "Le contrat et les factures sont momentanément indisponibles." },
      { status: 503 },
    );
  }

  return NextResponse.json(
    {
      devis: {
        ...devis.devis,
        lignes: devis.lignes,
        total_lisible: montantLisible(devis.devis.total_cents, devis.devis.currency),
      },
      contrat: contrat ?? null,
      factures: factures ?? [],
    },
    { headers: { "Cache-Control": "no-store, private" } },
  );
}

export async function PATCH(request: Request, context: { params: Promise<{ id: string }> }) {
  const acces = await exigerEspaceAdmin(request, "agency.manage");
  if (acces.reponse) return acces.reponse;
  const { agent } = acces;

  // Envoyer un devis engage l'agence sur un montant : une session volee ne doit
  // pas pouvoir le faire sans le code recu par e-mail.
  const reauthentification = await exigerReauthentification(request, agent.email);
  if (reauthentification) return reauthentification;

  const { id } = await context.params;
  if (!identifiant.safeParse(id).success) {
    return NextResponse.json({ error: "Identifiant de devis invalide." }, { status: 400 });
  }

  const devis = await lireDevis(agent, id);
  if (!devis.ok) return NextResponse.json({ error: devis.message }, { status: devis.statut });
  if (agent.portee !== null && !agent.portee.includes(devis.devis.tenant_id)) {
    return NextResponse.json({ error: "Devis introuvable." }, { status: 404 });
  }

  const resultat = await envoyerDevis(agent, id);
  if (!resultat.ok) {
    return NextResponse.json({ error: resultat.message }, { status: resultat.statut });
  }

  await journaliserAction(getAdminClient(), agent.email, {
    action: "devis_envoye",
    cible: "agency_quotes",
    cible_id: id,
    avant: { status: devis.devis.status },
    apres: { status: "envoye" },
    detail: { number: devis.devis.number, total_cents: devis.devis.total_cents },
  });

  const relu = await lireDevis(agent, id);
  return NextResponse.json({
    devis: relu.ok ? { ...relu.devis, lignes: relu.lignes } : devis.devis,
  });
}
/**
 * Enregistre la decision du client quand elle n'a pas ete prise en ligne.
 *
 * Un client accepte rarement a l'ecran : il appelle, il valide en seance, il
 * signe dans l'atelier. Sans cette route, l'agent n'a que deux choix — attendre
 * que le client se connecte, ou mentir dans le dossier en notant « accepte » sans
 * contrat. Aucun n'est acceptable : le premier perd la vente, le second produit
 * un dossier qui ne correspond pas a ce qui a ete signe.
 *
 * Ce n'est pas une porte de contournement. La decision transite par la meme
 * fonction que celle du client, donc le contrat nait dans la meme transaction et
 * le montant reporte sur la demande reste celui que le client a accepte. Seule
 * l'origine de la reponse change, et elle est inscrite dans le dossier.
 */
export async function POST(request: Request, context: { params: Promise<{ id: string }> }) {
  const acces = await exigerEspaceAdmin(request, "agency.manage");
  if (acces.reponse) return acces.reponse;
  const { agent } = acces;

  // Accepter un devis cree le contrat et engage le client sur son montant.
  const reauthentification = await exigerReauthentification(request, agent.email);
  if (reauthentification) return reauthentification;

  const { id } = await context.params;
  if (!identifiant.safeParse(id).success) {
    return NextResponse.json({ error: "Identifiant de devis invalide." }, { status: 400 });
  }

  const parsed = schemaDecision.safeParse(await request.json().catch(() => null));
  if (!parsed.success) {
    return NextResponse.json(
      { error: parsed.error.issues[0]?.message ?? "Decision invalide." },
      { status: 400 },
    );
  }

  const devis = await lireDevis(agent, id);
  if (!devis.ok) return NextResponse.json({ error: devis.message }, { status: devis.statut });
  if (agent.portee !== null && !agent.portee.includes(devis.devis.tenant_id)) {
    return NextResponse.json({ error: "Devis introuvable." }, { status: 404 });
  }

  // Le signataire est exige des la validation, pour qu'une erreur de saisie
  // remonte ici avec son message plutot que par une levee de la base, et que le
  // dossier ne porte jamais un contrat signe par personne.
  if (parsed.data.accepte && !parsed.data.signataire) {
    return NextResponse.json(
      { error: "Indiquez qui signe le devis." },
      { status: 400 },
    );
  }

  const resultat = await deciderDevis(
    agent,
    id,
    parsed.data.accepte,
    parsed.data.signataire ?? null,
    parsed.data.motif ?? null,
  );
  if (!resultat.ok) {
    return NextResponse.json({ error: resultat.message }, { status: resultat.statut });
  }

  // Accepter un devis cree un contrat : c'est l'acte qui engage le client, et
  // celui dont un arret de comptes aura besoin de retrouver l'auteur.
  await journaliserAction(getAdminClient(), agent.email, {
    action: parsed.data.accepte ? "devis_accepte" : "devis_refuse",
    cible: "agency_quotes",
    cible_id: id,
    avant: { status: devis.devis.status },
    apres: { status: parsed.data.accepte ? "accepte" : "refuse" },
    detail: {
      number: devis.devis.number,
      total_cents: devis.devis.total_cents,
      ...(parsed.data.accepte
        ? { signataire: parsed.data.signataire ?? null }
        : { motif: parsed.data.motif ?? null }),
    },
  });

  const relu = await lireDevis(agent, id);
  return NextResponse.json({ devis: relu.ok ? relu.devis : devis.devis });
}
