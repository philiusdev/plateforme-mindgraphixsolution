import { NextResponse } from "next/server";
import { z } from "zod";

import { decoderPreuve } from "@/lib/payment-proofs";
import { journaliserAction } from "@/lib/admin-journal";
import { authenticateSite } from "@/lib/site-auth";
import { getAdminClient } from "@/lib/supabase-admin";

/**
 * Depot d'une preuve de paiement pour une facture de l'espace appelant.
 *
 * Le paiement manuel est reel : le client regle (Wave, Orange Money, virement,
 * especes a l'agence...) puis depose un recu. L'API ne cree jamais
 * « facture payee » : le fichier est stocke source « site », statut
 * « en_attente », puis un administrateur le vérifie (relevé, référence
 * prestataire, montant) et clique « Valider » dans la console.
 *
 * Regles :
 *  - montant declare = montant de la facture, sinon refus explicite ;
 *  - fichier verifie au contenu (magic bytes) et en taille (≤ 5 Mo), jamais
 *    sur l'extension declaree ;
 *  - hash SHA-256 unique : un recu depose deux fois est refuse ;
 *  - 4 preuves en attente maximum par espace a la fois, pour eviter un spam ;
 *  - le fichier reste dans un bucket prive : jamais d'URL publique.
 */

export const maxDuration = 60;
const MAX_EN_ATTENTE = 4;

const CORPS_MAX = 8 * 1024 * 1024; // encodage base64 (5 Mo binaire × ~1.37)

const corpsSchema = z.object({
  facture: z.string().trim().min(1).max(80).optional(),
  facture_id: z.string().uuid().optional(),
  transaction_ref: z.string().trim().min(3).max(120),
  amount_declared: z.coerce.number().int().min(0).max(2_000_000_000),
  data_base64: z.string().min(1),
  file_name: z.string().trim().min(1).max(240).optional(),
}).strict();

export async function POST(request: Request): Promise<NextResponse> {
  const auth = await authenticateSite(request, { autoriserFacturation: true });
  if ("error" in auth) return NextResponse.json({ error: auth.error }, { status: auth.status });

  const annonce = Number(request.headers.get("content-length") ?? "0");
  if (Number.isFinite(annonce) && annonce > CORPS_MAX) {
    return NextResponse.json({ error: "Le dépôt dépasse la taille maximale autorisée." }, { status: 413 });
  }

  const corps = (await request.json().catch(() => null)) as unknown;
  const parsed = corpsSchema.safeParse(corps);
  if (!parsed.success) {
    return NextResponse.json({ error: "Informations invalides ou incomplètes." }, { status: 400 });
  }
  const donnees = parsed.data;

  // Recupere la facture de l'espace (un client ne peut pas deposer une
  // preuve pour l'espace d'un autre).
  const admin = getAdminClient();
  let requete = admin
    .from("billing_invoices")
    .select("id,number,status,amount_cents,currency,tenant_id")
    .eq("tenant_id", auth.tenantId);
  if (donnees.facture_id) requete = requete.eq("id", donnees.facture_id);
  else if (donnees.facture) requete = requete.eq("number", donnees.facture);
  else return NextResponse.json({ error: "Précisez facture ou facture_id." }, { status: 400 });

  const { data: facture, error: erreurFacture } = await requete.maybeSingle();
  if (erreurFacture) return NextResponse.json({ error: "Facture momentanément indisponible." }, { status: 503 });
  if (!facture) return NextResponse.json({ error: "Facture introuvable pour cet espace." }, { status: 404 });

  const PAYABLE = new Set(["open", "uncollectible"]);
  if (!PAYABLE.has(facture.status)) {
    return NextResponse.json({ error: `La facture ${facture.number} n’est pas en attente de paiement.` }, { status: 409 });
  }
  if (donnees.amount_declared !== facture.amount_cents) {
    return NextResponse.json(
      { error: `Le montant et la devise ne correspondent pas à la facture (${facture.amount_cents / 100} ${facture.currency}).` },
      { status: 422 },
    );
  }

  // Trop de preuves en attente pour cet espace : eviter le spam a l'admin.
  const { count, error: erreurComptage } = await admin
    .from("payment_proofs")
    .select("id", { count: "exact", head: true })
    .eq("tenant_id", auth.tenantId)
    .eq("status", "en_attente");
  if (erreurComptage) {
    console.error("[mgs-paiement] Comptage des preuves en attente impossible.", erreurComptage.message);
    return NextResponse.json({ error: "Les preuves de paiement sont momentanément indisponibles." }, { status: 503 });
  }
  if ((count ?? 0) >= MAX_EN_ATTENTE) {
    return NextResponse.json({ error: "Trop de preuves en attente pour cet espace. Patientez la revue d’une précédente." }, { status: 429 });
  }

  const decode = decoderPreuve(donnees.data_base64);
  if (!decode.ok) return NextResponse.json({ error: decode.erreur }, { status: 400 });
  const fichier = decode.fichier;

  // Un recu ne sert qu'une fois, meme depose par deux espaces differents.
  const { data: dejaDeposee } = await admin
    .from("payment_proofs")
    .select("id, invoice_number, tenant_id, created_at")
    .eq("file_hash", fichier.hash)
    .limit(1)
    .maybeSingle();
  if (dejaDeposee) {
    return NextResponse.json({ error: "Ce fichier de preuve a déjà été déposé." }, { status: 409 });
  }

  const preuveId = crypto.randomUUID();
  const filePath = `${auth.tenantId}/${preuveId}.${fichier.extension}`;
  const { error: erreurDepot } = await admin.storage
    .from("payment-proofs")
    .upload(filePath, fichier.octets, {
      contentType: fichier.mime,
      upsert: false,
    });
  if (erreurDepot) {
    console.error("[mgs-paiement] Bucket paiement-proofs indisponible.", erreurDepot.message);
    return NextResponse.json({ error: "Le stockage de la preuve est momentanément indisponible." }, { status: 503 });
  }

  const { error: erreurInsert } = await admin.from("payment_proofs").insert({
    tenant_id: auth.tenantId,
    invoice_kind: "billing_invoices",
    invoice_id: facture.id,
    invoice_number: facture.number,
    file_path: filePath,
    file_hash: fichier.hash,
    mime_type: fichier.mime,
    file_bytes: fichier.octets.length,
    file_name: typeof donnees.file_name === "string" ? donnees.file_name : null,
    amount_declared: donnees.amount_declared,
    transaction_ref: donnees.transaction_ref,
    declared_by: `site:${auth.siteId}`,
    source: "site",
    status: "en_attente",
  });
  if (erreurInsert) {
    console.error("[mgs-paiement] Insertion de la preuve impossible.", erreurInsert.message);
    await admin.storage.from("payment-proofs").remove([filePath]);
    return NextResponse.json({ error: "Preuve enregistrée nulle part ; réessayez plus tard." }, { status: 503 });
  }

  await journaliserAction(admin, `site:${auth.siteId}`, {
    action: "preuve_paiement_deposee",
    cible: "payment_proofs",
    cible_id: preuveId,
    detail: {
      tenant_id: auth.tenantId,
      invoice_number: facture.number,
      invoice_id: facture.id,
      amount_declared: donnees.amount_declared,
      transaction_ref: donnees.transaction_ref,
    },
  });

  return NextResponse.json({
    ok: true,
    preuve_id: preuveId,
    statut: "en_attente",
    message: "Preuve déposée. Un administrateur la vérifie contre vos relevés avec Wave / Orange Money.",
  });
}
