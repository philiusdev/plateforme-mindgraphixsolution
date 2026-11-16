import { NextResponse } from "next/server";
import { z } from "zod";

import { decoderPreuve } from "@/lib/payment-proofs";
import { exigerEspaceAdmin } from "@/lib/agency-facturation";
import { exigerReauthentification } from "@/lib/admin-step-up-http";
import { journaliserAction } from "@/lib/admin-journal";
import { getAdminClient } from "@/lib/supabase-admin";

/**
 * Comptoir agence (B) : un client regle en personne, l'agent/presentateur la
 * facture et la preuve. Une seule requete = preuve recue + facture marquee
 * payee. L'encaissement reste un acte reel — l'agent doit avoir la facture et
 * la preuve en main, et confirme via code confidentiel.
 */

export const maxDuration = 60;
const CORPS_MAX = 8 * 1024 * 1024;

const corpsSchema = z.object({
  invoice_id: z.string().uuid().optional(),
  invoice_number: z.string().trim().min(1).max(80).optional(),
  transaction_ref: z.string().trim().min(3).max(120),
  amount_declared: z.coerce.number().int().min(0).max(2_000_000_000),
  data_base64: z.string().min(1),
  file_name: z.string().trim().min(1).max(240).optional(),
}).strict();

export async function POST(request: Request) {
  const acces = await exigerEspaceAdmin(request, "billing.manage");
  if (acces.reponse) return acces.reponse;
  const { agent } = acces;
  // Acte comptable : reauthentification.
  const reauthentification = await exigerReauthentification(request, agent.email);
  if (reauthentification) return reauthentification;

  const annonce = Number(request.headers.get("content-length") ?? "0");
  if (Number.isFinite(annonce) && annonce > CORPS_MAX) {
    return NextResponse.json({ error: "Trop volumineux." }, { status: 413 });
  }

  const corpsBrut = (await request.json().catch(() => null)) as unknown;
  const parsed = corpsSchema.safeParse(corpsBrut);
  if (!parsed.success) return NextResponse.json({ error: "Données invalides." }, { status: 400 });
  const donnees = parsed.data;

  const admin = getAdminClient();
  let requete = admin.from("billing_invoices")
    .select("id,number,status,amount_cents,currency,tenant_id");
  if (agent.portee && agent.portee.length) {
    requete = requete.in("tenant_id", agent.portee);
  }
  if (donnees.invoice_id) requete = requete.eq("id", donnees.invoice_id);
  else requete = requete.eq("number", donnees.invoice_number as string);

  const { data: facture, error: erreurFacture } = await requete.maybeSingle();
  if (erreurFacture) return NextResponse.json({ error: "Facture indisponible." }, { status: 503 });
  if (!facture) return NextResponse.json({ error: "Facture introuvable." }, { status: 404 });

  const PAYABLE = new Set(["open", "uncollectible"]);
  if (!PAYABLE.has(facture.status)) {
    return NextResponse.json({ error: "La facture n’est pas en attente de paiement." }, { status: 409 });
  }
  if (donnees.amount_declared !== facture.amount_cents) {
    return NextResponse.json(
      { error: `Le montant doit égaler la facture (${facture.amount_cents / 100} ${facture.currency}).` },
      { status: 422 },
    );
  }

  const decode = decoderPreuve(donnees.data_base64);
  if (!decode.ok) return NextResponse.json({ error: decode.erreur }, { status: 400 });
  const fichier = decode.fichier;

  const { data: dejaDeposee } = await admin
    .from("payment_proofs")
    .select("id")
    .eq("file_hash", fichier.hash)
    .limit(1)
    .maybeSingle();
  if (dejaDeposee) return NextResponse.json({ error: "Ce fichier a déjà été déposé." }, { status: 409 });

  const preuveId = crypto.randomUUID();
  const filePath = `${facture.tenant_id}/${preuveId}.${fichier.extension}`;
  const { error: erreurDepot } = await admin.storage
    .from("payment-proofs")
    .upload(filePath, fichier.octets, { contentType: fichier.mime, upsert: false });
  if (erreurDepot) return NextResponse.json({ error: "Stockage indisponible." }, { status: 503 });

  const { error: erreurInsert } = await admin.from("payment_proofs").insert({
    tenant_id: facture.tenant_id,
    invoice_kind: "billing_invoices",
    invoice_id: facture.id,
    invoice_number: facture.number,
    file_path: filePath,
    file_hash: fichier.hash,
    mime_type: fichier.mime,
    file_bytes: fichier.octets.length,
    file_name: donnees.file_name ?? null,
    amount_declared: donnees.amount_declared,
    transaction_ref: donnees.transaction_ref,
    declared_by: `admin:${agent.email}`,
    source: "agence",
    status: "en_attente",
  });
  if (erreurInsert) {
    await admin.storage.from("payment-proofs").remove([filePath]);
    return NextResponse.json({ error: "Preuve non enregistrée ; réessayez." }, { status: 503 });
  }

  // Marquer la facture payee (regle metier homologue a l'encaissement UI).
  const { error: erreurSolder } = await admin
    .from("billing_invoices")
    .update({ status: "paid", paid_at: new Date().toISOString() })
    .eq("id", facture.id);
  if (erreurSolder) {
    console.error("[mgs-facturation] Preuve validee mais facture non mise a jour.", erreurSolder.message);
    return NextResponse.json({ error: "Preuve enregistrée mais la facture n’a pas pu être marquée payée. Vérifiez l’état en base." }, { status: 502 });
  }

  await journaliserAction(admin, agent.email, {
    action: "preuve_paiement_comptoir",
    cible: "payment_proofs",
    cible_id: preuveId,
    detail: {
      tenant_id: facture.tenant_id,
      invoice_number: facture.number,
      invoice_id: facture.id,
      amount_declared: donnees.amount_declared,
      transaction_ref: donnees.transaction_ref,
    },
  });

  return NextResponse.json({ ok: true, preuve_id: preuveId, statut: "validee" });
}
