import { NextResponse } from "next/server";
import { z } from "zod";

import { encaisserFacture, exigerEspaceAdmin } from "@/lib/agency-facturation";
import { exigerReauthentification } from "@/lib/admin-step-up-http";
import { journaliserAction, journaliserAccesDonnees } from "@/lib/admin-journal";
import { getAdminClient } from "@/lib/supabase-admin";

/**
 * Handler d'une preuve precise :
 *   GET    [id]?fichier=1      -> octets du fichier (l'admin doit pouvoir le verifier)
 *   POST   [id] {action:'valider'|'rejeter', raison?}  -> decision
 *
 * La validation marque la facture payee (regle metier existante) : aucune
 * ecriture n'est inventee pour le chemin agency, on reutilise la meme
 * transaction que "Enregistrer un encaissement".
 */
export async function GET(request: Request, context: { params: Promise<{ id: string }> }) {
  const acces = await exigerEspaceAdmin(request, "billing.view");
  if (acces.reponse) return acces.reponse;

  const { id } = await context.params;
  const admin = getAdminClient();
  // Lecture d'une donnee de facturation personnelle : trace minimale.
  await journaliserAccesDonnees(admin, acces.agent.email, {
    categorie: "factures",
    cible: "payment_proofs",
    cibleId: id,
    perimetre: "detail",
  });
  const { data: preuve, error } = await admin
    .from("payment_proofs")
    .select("file_path,mime_type,tenant_id,file_name")
    .eq("id", id)
    .maybeSingle();
  if (error) return NextResponse.json({ error: "Preuve indisponible." }, { status: 503 });
  if (!preuve) return NextResponse.json({ error: "Preuve introuvable." }, { status: 404 });
  if (acces.agent.portee && !acces.agent.portee.includes(preuve.tenant_id as string)) {
    return NextResponse.json({ error: "Preuve introuvable." }, { status: 404 });
  }

  const { data: blob, error: erreurFichier } = await admin.storage
    .from("payment-proofs")
    .download(preuve.file_path as string);
  if (erreurFichier || !blob) {
    console.error("[mgs-facturation] Fichier introuvable dans payment-proofs.", erreurFichier?.message);
    return NextResponse.json({ error: "Fichier introuvable." }, { status: 404 });
  }
  const octets = Buffer.from(await blob.arrayBuffer());
  return new NextResponse(octets, {
    status: 200,
    headers: {
      "Content-Type": String(preuve.mime_type ?? "application/octet-stream"),
      "Content-Disposition": `inline; filename="${(preuve.file_name as string | null) ?? "preuve"}"`,
      "Cache-Control": "no-store",
      "X-Content-Type-Options": "nosniff",
    },
  });
}

const agirSchema = z.object({
  action: z.enum(["valider", "rejeter"]),
  raison: z.string().trim().min(3).max(300).optional(),
}).strict();

export async function POST(request: Request, context: { params: Promise<{ id: string }> }) {
  const acces = await exigerEspaceAdmin(request, "billing.manage");
  if (acces.reponse) return acces.reponse;
  const { agent } = acces;
  // Validation = acte comptable : reauthentification.
  const reauthentification = await exigerReauthentification(request, agent.email);
  if (reauthentification) return reauthentification;

  const { id } = await context.params;
  const parsed = agirSchema.safeParse(await request.json().catch(() => null));
  if (!parsed.success) return NextResponse.json({ error: "Action invalide." }, { status: 400 });
  const action = parsed.data.action;

  const admin = getAdminClient();
  const { data: preuve, error: erreurLecture } = await admin
    .from("payment_proofs")
    .select("id,tenant_id,invoice_kind,invoice_id,invoice_number,amount_declared,status,file_name")
    .eq("id", id)
    .maybeSingle();
  if (erreurLecture) return NextResponse.json({ error: "Preuve momentanément indisponible." }, { status: 503 });
  if (!preuve) return NextResponse.json({ error: "Preuve introuvable." }, { status: 404 });
  if (agent.portee && !agent.portee.includes(preuve.tenant_id as string)) {
    return NextResponse.json({ error: "Preuve introuvable." }, { status: 404 });
  }
  if (preuve.status !== "en_attente") {
    return NextResponse.json({ error: "Cette preuve a déjà été traitée." }, { status: 409 });
  }

  if (action === "rejeter") {
    const raison = parsed.data.raison?.trim();
    if (!raison) return NextResponse.json({ error: "Précisez le motif du rejet." }, { status: 400 });
    const { error } = await admin.from("payment_proofs").update({
      status: "rejetee",
      reviewed_by: agent.email,
      reviewed_at: new Date().toISOString(),
      rejection_reason: raison,
    }).eq("id", id);
    if (error) return NextResponse.json({ error: "La preuve n’a pas pu être rejetée." }, { status: 503 });
    await journaliserAction(admin, agent.email, {
      action: "preuve_paiement_rejetee",
      cible: "payment_proofs",
      cible_id: id,
      detail: { tenant_id: preuve.tenant_id, invoice_number: preuve.invoice_number, motif: raison },
    });
    return NextResponse.json({ ok: true, statut: "rejetee" });
  }

  // Validation : marquer la facture payee (regle metier existante).
  if (preuve.invoice_kind === "agency_invoices") {
    const resultat = await encaisserFacture(agent, preuve.invoice_id as string);
    if (!resultat.ok) {
      return NextResponse.json(
        { error: resultat.statut === 404 ? "Facture introuvable (déjà payée ?)" : resultat.message },
        { status: resultat.statut ?? 502 },
      );
    }
  } else {
    // billing_subscriptions : regle generique
    const { error: erreurMaj } = await admin
      .from("billing_invoices")
      .update({ status: "paid", paid_at: new Date().toISOString() })
      .eq("id", preuve.invoice_id)
      .in("status", ["open", "uncollectible"]);
    if (erreurMaj) return NextResponse.json({ error: "La facture n’a pas pu être marquée payée." }, { status: 503 });
  }

  const { error: erreurMajPreuve } = await admin.from("payment_proofs").update({
    status: "validee",
    reviewed_by: agent.email,
    reviewed_at: new Date().toISOString(),
  }).eq("id", id);
  if (erreurMajPreuve) {
    // La facture est payee, mais la preuve n'a pas pu etre marquee : a
    // retoucher en base ; signale explicitement plutot que masquer.
    console.error("[mgs-facturation] Preuve validee mais statut non mis a jour.", erreurMajPreuve.message);
  }

  await journaliserAction(admin, agent.email, {
    action: "preuve_paiement_validee",
    cible: "payment_proofs",
    cible_id: id,
    detail: {
      tenant_id: preuve.tenant_id,
      invoice_number: preuve.invoice_number,
      invoice_kind: preuve.invoice_kind,
      invoice_id: preuve.invoice_id,
      amount_declared: preuve.amount_declared,
    },
  });

  return NextResponse.json({ ok: true, statut: "validee" });
}
