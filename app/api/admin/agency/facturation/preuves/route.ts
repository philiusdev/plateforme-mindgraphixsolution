import { NextResponse } from "next/server";

import { exigerEspaceAdmin } from "@/lib/agency-requests";
import { journaliserAccesDonnees } from "@/lib/admin-journal";
import { getAdminClient } from "@/lib/supabase-admin";

/**
 * Liste des preuves de paiement en attente pour l'administration.
 *
 * Chaque preuve est jointe avec le nom de l'espace et le montant de la
 * facture, pour que la verification se fasse en un coup d'oeuil (relevé
 * Wave / Orange Money). Le fichier reste dans le bucket prive ; la lecture
 * des octets est assuree par la route [id]/fichier.
 */
export async function GET(request: Request) {
  const acces = await exigerEspaceAdmin(request, "billing.view");
  if (acces.reponse) return acces.reponse;

  const url = new URL(request.url);
  const statut = url.searchParams.get("statut") === "validees" ? "validee"
    : url.searchParams.get("statut") === "rejetees" ? "rejetee"
    : "en_attente";
  const limite = Math.min(50, Number(url.searchParams.get("taille") ?? "20") || 20);

  const admin = getAdminClient();
  // Liste de donnees de facturation personnelles : trace minimale.
  await journaliserAccesDonnees(admin, acces.agent.email, {
    categorie: "factures",
    cible: "payment_proofs",
    cibleId: null,
    perimetre: "liste",
  });
  let requete = admin
    .from("payment_proofs")
    .select("id,tenant_id,invoice_kind,invoice_id,invoice_number,amount_declared,transaction_ref,file_path,file_name,mime_type,file_bytes,source,status,declared_by,created_at,reviewed_at,rejection_reason")
    .eq("status", statut)
    .order("created_at", { ascending: false })
    .limit(limite);
  if (acces.agent.portee) {
    requete = requete.in("tenant_id", acces.agent.portee);
  }

  const { data: preuves, error } = await requete;
  if (error) {
    console.error("[mgs-facturation] Lecture des preuves impossible.", error.message);
    return NextResponse.json({ error: "Les preuves sont indisponibles." }, { status: 503 });
  }

  // Joindre les espaces.
  const idsEspaces = [...new Set((preuves ?? []).map((p) => p.tenant_id as string))];
  const espaces = new Map<string, { name: string }>();
  if (idsEspaces.length) {
    const { data } = await admin.from("tenants").select("id,name,slug").in("id", idsEspaces);
    for (const espace of data ?? []) {
      espaces.set(espace.id as string, { name: String(espace.name ?? espace.id) });
    }
  }

  // Joindre les montants de factures.
  const billingIds = (preuves ?? []).filter((p) => p.invoice_kind === "billing_invoices").map((p) => p.invoice_id as string);
  const agencyIds = (preuves ?? []).filter((p) => p.invoice_kind === "agency_invoices").map((p) => p.invoice_id as string);
  const montants = new Map<string, number>();
  if (billingIds.length) {
    const { data } = await admin.from("billing_invoices").select("id,amount_cents").in("id", billingIds);
    for (const ligne of data ?? []) { montants.set(`b:${ligne.id}`, ligne.amount_cents as number); }
  }
  if (agencyIds.length) {
    const { data } = await admin.from("agency_invoices").select("id,total_cents").in("id", agencyIds);
    for (const ligne of data ?? []) { montants.set(`a:${ligne.id}`, ligne.total_cents as number); }
  }

  const lignes = (preuves ?? []).map((p) => ({
    id: p.id,
    tenant_id: p.tenant_id,
    tenant_name: espaces.get(p.tenant_id as string)?.name ?? "—",
    invoice_kind: p.invoice_kind,
    invoice_number: p.invoice_number,
    amount_declared: p.amount_declared,
    amount_invoice: p.invoice_kind === "billing_invoices"
      ? montants.get(`b:${p.invoice_id}`) ?? null
      : montants.get(`a:${p.invoice_id}`) ?? null,
    transaction_ref: p.transaction_ref,
    file_name: p.file_name,
    mime_type: p.mime_type,
    file_bytes: p.file_bytes,
    source: p.source,
    status: p.status,
    declared_by: p.declared_by,
    created_at: p.created_at,
    reviewed_at: p.reviewed_at,
    rejection_reason: p.rejection_reason,
  }));

  return NextResponse.json({ preuves: lignes });
}
