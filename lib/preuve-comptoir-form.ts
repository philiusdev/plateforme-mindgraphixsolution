/**
 * Formulaire comptoir d'une preuve de paiement : calculs purs, sans React.
 *
 * Le corps produit est exactement celui que le schema comptoir de `mgs-vps`
 * accepte (`admin-agence-preuves`) : `invoice_id`, `transaction_ref`,
 * `amount_declared` en centimes, `data_base64` et `file_name` optionnel. Le
 * schema est strict : aucune cle de plus ne part pour une facture
 * d'abonnement. Pour une facture d'agence, le discriminateur `invoice_kind`
 * n'est ajoute que dans ce cas, afin que le meme formulaire couvre les deux
 * familles sans casser le contrat abonnement deja livre.
 */

export type FactureCibleComptoir = {
  id: string;
  /** `billing_invoices` (abonnement) ou `agency_invoices` (prestation agence). */
  invoiceKind?: string;
};

export type CorpsComptoir = {
  invoice_id: string;
  transaction_ref: string;
  amount_declared: number;
  data_base64: string;
  file_name?: string;
  invoice_kind?: string;
};

/** Retire le prefixe `data:...;base64,` d'une lecture de fichier navigateur. */
export function extraireBase64(lecture: string): string {
  const separateur = lecture.indexOf(",");
  if (lecture.startsWith("data:") && separateur !== -1) return lecture.slice(separateur + 1);
  return lecture;
}

/** Montant saisi en francs, converti en centimes comme le reste de la console. */
export function montantSaisiCents(valeur: string): number | null {
  const nettoye = valeur.trim().replace(",", ".");
  if (nettoye === "") return null;
  const brute = Number(nettoye);
  if (!Number.isFinite(brute) || brute < 0) return null;
  return Math.round(brute) * 100;
}

/**
 * Corps exact de `POST /api/admin/agency/facturation/preuves/comptoir`
 * (relais console de `POST /v1/admin/agency/facturation/preuves/comptoir`).
 *
 * `file_name` n'est joint que s'il est non vide : le schema l'accepte en
 * option sans chaine vide. `invoice_kind` ne part que pour une facture
 * d'agence explicite ; absent ou `billing_invoices`, le corps reste celui du
 * contrat abonnement.
 */
export function construireCorpsComptoir(params: {
  facture: FactureCibleComptoir;
  reference: string;
  montantCents: number;
  dataBase64: string;
  fileName?: string | null;
}): CorpsComptoir {
  const corps: CorpsComptoir = {
    invoice_id: params.facture.id,
    transaction_ref: params.reference.trim(),
    amount_declared: params.montantCents,
    data_base64: params.dataBase64,
  };
  const nom = params.fileName?.trim();
  if (nom) corps.file_name = nom.slice(0, 240);
  if (params.facture.invoiceKind === "agency_invoices") corps.invoice_kind = "agency_invoices";
  return corps;
}

/**
 * Raison de ne pas envoyer, ou `null` si la saisie est complete.
 *
 * La concordance du montant avec la facture n'est volontairement pas exige ici :
 * le serveur la tranche (422 si le montant declare differe de la facture) et
 * son message s'affiche tel quel. Le formulaire ne fait que garantir que
 * chaque champ obligatoire est present.
 */
export function erreurSaisieComptoir(params: {
  factureId: string;
  reference: string;
  montantCents: number | null;
  aFichier: boolean;
}): string | null {
  if (!params.factureId) return "Choisissez la facture à payer.";
  if (params.montantCents === null || params.montantCents < 0) return "Indiquez le montant reçu.";
  const reference = params.reference.trim();
  if (reference.length < 3 || reference.length > 120) return "Indiquez la référence du reçu (3 caractères minimum).";
  if (!params.aFichier) return "Joignez le fichier justificatif (JPEG, PNG ou PDF).";
  return null;
}
