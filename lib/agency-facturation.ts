import { exigerEspaceAdmin, type Agent } from "./agency-requests";

/**
 * Devis, contrats et factures d'une demande d'agence : presentation conservee.
 *
 * La chaine complete (creation de devis, envoi, decision, contrat, facture,
 * encaissement) vit dans `mgs-vps`, dans les memes transactions que le
 * journal : la console relaie les routes devis, contrat-facture et factures
 * par `proxyAdmin`. Les fonctions d'ecriture historiques
 * de ce module refusent donc explicitement (`EchecRpc` 503), jamais un faux
 * devis ni un faux encaissement. Seuls les types de lignes et le formatage
 * de montant, purs, sont conserves.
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

/** Montant en centimes rendu lisible : centimes separes par un espace insécable. */
export function montantLisible(cents: number | null, devise = "XOF"): string {
  if (cents === null) return "—";
  const entier = Math.trunc(cents / 100);
  const reste = Math.abs(cents % 100);
  return `${new Intl.NumberFormat("fr-FR").format(entier)}${reste ? `,${String(reste).padStart(2, "0")}` : ""} ${devise}`;
}

export type EchecRpc = { ok: false; statut: 400 | 404 | 409 | 503; message: string };

/** Refus explicite commun aux anciennes ecritures de la chaine. */
function refusEcriture(message: string): EchecRpc {
  return { ok: false, statut: 503, message };
}

const MESSAGE_NON_PORTE =
  "La chaîne devis, contrat et facture est portée par mgs-vps via /api/admin/agency/devis : " +
  "aucun devis, contrat ni facture n’a été créé ou modifié ici.";

/** Etape 1 : chiffrer une demande. */
export async function creerDevis(
  _agent: Agent,
  _requestId: string,
  _lignes: Array<{ service_id?: string | null; label: string; quantity: number; unit_price_cents: number }>,
  _joursValidite: number,
  _notes: string | null,
): Promise<{ ok: true; devis: Devis } | EchecRpc> {
  return refusEcriture(MESSAGE_NON_PORTE);
}

/** Relit un devis et ses lignes. */
export async function lireDevis(
  _agent: Agent,
  _id: string,
): Promise<{ ok: true; devis: Devis; lignes: LigneDevis[] } | EchecRpc> {
  return refusEcriture(MESSAGE_NON_PORTE);
}

/** Etape 2 : envoyer le devis au client. */
export async function envoyerDevis(_agent: Agent, _id: string): Promise<EchecRpc | { ok: true }> {
  return refusEcriture(MESSAGE_NON_PORTE);
}

/** Etape 3 : la decision du client. */
export async function deciderDevis(
  _agent: Agent,
  _id: string,
  _accepte: boolean,
  _signataire: string | null,
  _motif: string | null,
): Promise<EchecRpc | { ok: true }> {
  return refusEcriture(MESSAGE_NON_PORTE);
}

/** Etape 4 : emettre la facture d'un contrat. */
export async function emettreFacture(
  _agent: Agent,
  _contractId: string,
  _joursEcheance: number,
): Promise<EchecRpc | { ok: true; facture: Facture }> {
  return refusEcriture(MESSAGE_NON_PORTE);
}

/** Etape 5 : encaisser. */
export async function encaisserFacture(_agent: Agent, _id: string): Promise<EchecRpc | { ok: true }> {
  return refusEcriture(MESSAGE_NON_PORTE);
}

export { exigerEspaceAdmin };
