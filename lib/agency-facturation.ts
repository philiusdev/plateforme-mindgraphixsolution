import type { SupabaseClient } from "@supabase/supabase-js";

import { exigerEspaceAdmin, type Agent } from "./agency-requests";

/**
 * Devis, contrats et factures d'une demande d'agence.
 *
 * Ce module ne decide rien. Les regles — un devis envoye ne change plus de
 * montant, une acceptance produit un contrat dans la meme transaction, une
 * facture reprend le montant du devis — vivent dans la migration
 * `202610070001_agence_devis_contrats_factures.sql`. Les appeler par fonction
 * plutoque par ecriture directe est donc ce qui les rend applicables : une
 * route qui contournait `agency_devis_decider` pour Pose lui-meme acceptation
 * et contrat pourrait produire un devis accepte sans contrat, c'est-a-dire
 * exactement l'absence que la chaine vient combler.
 *
 * Cette separation n'est pas une preference de style. La regle metier d'une
 * chaine de vente se teste en base, sur une base reelle ; la verifier en
 * TypeScript obligerait a la dupliquer et la desynchroniserait de la premiere
 * copie des qu'on aurait negligee.
 */

/** Une ligne de devis, telle que la base la conserve. */
export type LigneDevis = {
  id: string;
  quote_id: string;
  service_id: string | null;
  label: string;
  quantity: number;
  unit_price_cents: number;
  amount_cents: number;
  sort_order: number;
};

/** Un devis et son total. */
export type Devis = {
  id: string;
  tenant_id: string;
  request_id: string;
  number: string;
  status: "brouillon" | "envoye" | "accepte" | "refuse" | "expire" | "remplace";
  currency: string;
  total_cents: number | null;
  valid_until: string | null;
  notes: string | null;
  issued_at: string | null;
  accepted_at: string | null;
  declined_at: string | null;
  declined_reason: string | null;
  created_at: string;
};

export type Contrat = {
  id: string;
  tenant_id: string;
  quote_id: string;
  request_id: string;
  number: string;
  status: "actif" | "rompu" | "acheve";
  signed_by_name: string;
  signed_at: string;
};

export type Facture = {
  id: string;
  tenant_id: string;
  contract_id: string;
  request_id: string;
  billing_invoice_id: string | null;
  number: string;
  status: "emise" | "payee" | "annulee";
  currency: string;
  total_cents: number;
  issued_at: string;
  due_at: string | null;
  paid_at: string | null;
};

/**
 * Codes que la couche de transport rend quand la fonction n'existe pas encore.
 *
 * `PGRST202` est leve par PostgREST quand le nom de la fonction est inconnu,
 * `42883` par Postgres pour un identifiant inexistant. Les deux signifient la
 * meme chose ici : la migration qui porte la chaine n'est pas encore appliquee.
 * Le dire explicitement evite qu'un agent conclude que la chaine est cassee.
 */
const FONCTION_ABSENTE = ["PGRST202", "42883"];

export type EchecRpc = { ok: false; statut: 400 | 404 | 409 | 503; message: string };

function erreurRpc(
  erreur: { code?: string; message: string },
  repli: string,
): EchecRpc {
  if (FONCTION_ABSENTE.includes(erreur.code ?? "")) {
    return {
      ok: false,
      statut: 503,
      message:
        "La chaîne devis, contrat et facture n’est pas encore disponible. La migration 202610070001 doit être appliquée.",
    };
  }
  // Les levees de la base sont ecrites pour un lecteur humain et disent la
  // cause : « Devis CTR-… deja facture » vaut mieux qu'une panne generique.
  // Elles viennent de fonctions `security definer` ecrites ici, donc leur
  // message n'expose rien que l'appelant ne connaisse deja.
  console.error("[mgs-api] Chaine d'agence refusee.", erreur.message);
  const regle = erreur.message.match(/^([^:]+):/);
  return { ok: false, statut: 409, message: regle ? regle[1].trim() : repli };
}

/** Montant en centimes rendu lisible : centimes separes par un espace insécable. */
export function montantLisible(cents: number | null, devise = "XOF"): string {
  if (cents === null) return "—";
  const entier = Math.trunc(cents / 100);
  const reste = Math.abs(cents % 100);
  return `${new Intl.NumberFormat("fr-FR").format(entier)}${reste ? `,${String(reste).padStart(2, "0")}` : ""} ${devise}`;
}

/**
 * Etape 1 : chiffrer une demande.
 *
 * Le total n'est pas fourni par l'appelant. Il n'y a pas de champ pour lui
 * transmettre : la base le recalcule depuis les lignes, parce qu'un total saisi
 * deux fois — une fois en ligne, une fois en total — finit toujours par diverger.
 */
export async function creerDevis(
  agent: Agent,
  requestId: string,
  lignes: Array<{ service_id?: string | null; label: string; quantity: number; unit_price_cents: number }>,
  joursValidite: number,
  notes: string | null,
): Promise<{ ok: true; devis: Devis } | EchecRpc> {
  const { data, error } = await agent.supabase.rpc("agency_devis_creer", {
    p_request_id: requestId,
    p_lignes: lignes,
    p_jours_validite: joursValidite,
    p_notes: notes,
  });
  if (error) return erreurRpc(error, "Le devis n’a pas pu être enregistré.");

  const cree = ((Array.isArray(data) ? data[0] : data) ?? {}) as { id?: string; number?: string };
  if (!cree.id) return { ok: false, statut: 503, message: "Le devis n’a pas pu être relu." };

  const devis = await lireDevis(agent, cree.id);
  return devis.ok ? { ok: true, devis: devis.devis } : devis;
}

/** Relit un devis et ses lignes. */
export async function lireDevis(
  agent: Agent,
  id: string,
): Promise<{ ok: true; devis: Devis; lignes: LigneDevis[] } | EchecRpc> {
  const colonnesDevis =
    "id,tenant_id,request_id,number,status,currency,total_cents,valid_until,notes,issued_at,accepted_at,declined_at,declined_reason,created_at";
  const colonnesLignes = "id,quote_id,service_id,label,quantity,unit_price_cents,amount_cents,sort_order";

  const { data, error } = await agent.supabase
    .from("agency_quotes")
    .select(colonnesDevis)
    .eq("id", id)
    .maybeSingle();
  if (error) {
    console.error("[mgs-api] Devis illisible.", error.message);
    return { ok: false, statut: 503, message: "Ce devis est momentanément indisponible." };
  }
  if (!data) return { ok: false, statut: 404, message: "Devis introuvable." };

  const { data: lignes, error: erreurLignes } = await agent.supabase
    .from("agency_quote_items")
    .select(colonnesLignes)
    .eq("quote_id", id)
    .order("sort_order", { ascending: true });
  if (erreurLignes) {
    console.error("[mgs-api] Lignes de devis illisibles.", erreurLignes.message);
    return { ok: false, statut: 503, message: "Les lignes de ce devis sont momentanément indisponibles." };
  }

  return { ok: true, devis: data as Devis, lignes: (lignes ?? []) as LigneDevis[] };
}

/**
 * Etape 2 : envoyer le devis au client.
 *
 * Apres cet appel, le montant est visible du client et fige. La base refuse
 * ensuite toute modification : le client ne peut pas signer autre chose que ce
 * qu'il a lu.
 */
export async function envoyerDevis(agent: Agent, id: string): Promise<EchecRpc | { ok: true }> {
  const { error } = await agent.supabase.rpc("agency_devis_envoyer", { p_quote_id: id });
  if (error) return erreurRpc(error, "Le devis n’a pas pu être envoyé.");
  return { ok: true };
}

/**
 * Etape 3 : la decision du client.
 *
 * Deleguee a la base, qui produit le contrat et reporte le montant dans la
 * seule transaction qui fait les deux.
 */
export async function deciderDevis(
  agent: Agent,
  id: string,
  accepte: boolean,
  signataire: string | null,
  motif: string | null,
): Promise<EchefRpcResult> {
  const { error } = await agent.supabase.rpc("agency_devis_decider", {
    p_quote_id: id,
    p_accepte: accepte,
    p_signataire: signataire,
    p_motif: motif,
  });
  if (error) return erreurRpc(error, "La décision n’a pas pu être enregistrée.");
  return { ok: true };
}

type EchefRpcResult = { ok: true } | EchecRpc;

/** Etape 4 : emettre la facture d'un contrat. */
export async function emettreFacture(
  agent: Agent,
  contractId: string,
  joursEcheance: number,
): Promise<EchecRpc | { ok: true; facture: Facture }> {
  const { data, error } = await agent.supabase.rpc("agency_facture_emettre", {
    p_contract_id: contractId,
    p_jours_echeance: joursEcheance,
  });
  if (error) return erreurRpc(error, "La facture n’a pas pu être émise.");

  const emise = ((Array.isArray(data) ? data[0] : data) ?? {}) as { id?: string };
  if (!emise.id) return { ok: false, statut: 503, message: "La facture n’a pas pu être relue." };

  const colonnesFacture =
    "id,tenant_id,contract_id,request_id,billing_invoice_id,number,status,currency,total_cents,issued_at,due_at,paid_at";
  const { data: facture, error: erreurLecture } = await agent.supabase
    .from("agency_invoices")
    .select(colonnesFacture)
    .eq("id", emise.id)
    .maybeSingle();
  if (erreurLecture || !facture) {
    return { ok: false, statut: 503, message: "La facture a été émise mais ne peut pas être relue." };
  }
  return { ok: true, facture: facture as Facture };
}

/**
 * Etape 5 : encaisser.
 *
 * La facture et la demande bougent ensemble, sinon un arret de comptes ne sait
 * plus ce qui est encaisse : l'une des deux afficherait paye quand l'autre dit
 * l'inverse.
 */
export async function encaisserFacture(agent: Agent, id: string): Promise<EchecRpc | { ok: true }> {
  const { error } = await agent.supabase.rpc("agency_facture_encaisser", { p_invoice_id: id });
  if (error) return erreurRpc(error, "L’encaissement n’a pas pu être enregistré.");
  return { ok: true };
}

export { exigerEspaceAdmin };