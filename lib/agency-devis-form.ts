/**
 * Formulaire de creation de devis en lignes : calculs purs, sans React.
 *
 * Le total affiche ici ne sert qu'a guider la saisie : le total facture reste
 * celui que `mgs-vps` calcule a la creation (quantite x prix unitaire par
 * ligne) et renvoie dans la reponse. Les bornes sont celles du schema de
 * creation cote mgs (`admin-agency-documents`) : 1 a 30 lignes, libelle de 1
 * a 200 caracteres, quantite strictement positive, prix unitaire en centimes
 * entier positif ou nul, validite de 1 a 365 jours, notes de 2000 caracteres
 * au maximum. Aucun champ n'est invente : le corps produit est exactement
 * celui que `POST /v1/admin/agency/devis` accepte.
 */

export type LigneSaisie = {
  label: string;
  /** Saisie texte libre du navigateur : chaine du champ nombre. */
  quantite: string;
  /** Saisie en francs (monnaie sans centimes dans cette console) : chaine du champ nombre. */
  prixUnitaire: string;
};

export type LigneDevisPayload = {
  label: string;
  quantity: number;
  unit_price_cents: number;
  sort_order: number;
};

export type AnalyseLignes = {
  lignes: LigneDevisPayload[];
  total_cents: number;
  erreur: string | null;
};

export const MAX_LIGNES_DEVIS = 30;
const PRIX_UNITAIRE_MAX_CENTS = 10_000_000_000;
const QUANTITE_MAX = 1_000_000;

export function nouvelleLigneSaisie(): LigneSaisie {
  return { label: "", quantite: "1", prixUnitaire: "" };
}

/** Lit un nombre saisi, virgule decimale comprise (« 1,5 »). */
function nombreSaisi(valeur: string): number {
  const nettoye = valeur.trim().replace(",", ".");
  if (nettoye === "") return Number.NaN;
  return Number(nettoye);
}

/** Quantite telle que le serveur la retient : arrondie au millieme. */
function quantiteArrondie(valeur: string): number {
  const brute = nombreSaisi(valeur);
  if (!Number.isFinite(brute)) return Number.NaN;
  return Math.round(brute * 1000) / 1000;
}

/** Prix unitaire saisi en francs, converti en centimes comme le reste de la console. */
function prixUnitaireCents(valeur: string): number {
  const brute = nombreSaisi(valeur);
  if (!Number.isFinite(brute)) return Number.NaN;
  return Math.round(brute) * 100;
}

/** Montant d'une ligne saisie, ou `null` si la saisie ne permet pas encore de le calculer. */
export function montantLigneCents(ligne: LigneSaisie): number | null {
  const quantite = quantiteArrondie(ligne.quantite);
  const prix = prixUnitaireCents(ligne.prixUnitaire);
  if (!Number.isFinite(quantite) || quantite <= 0 || !Number.isFinite(prix) || prix < 0) return null;
  return Math.round(quantite * prix);
}

/**
 * Valide les lignes saisies et calcule le total affiche.
 *
 * Le total d'une ligne suit la regle du serveur (`Math.round(quantite x prix
 * unitaire en centimes)`) pour que le total annonce a l'agent soit celui que
 * la creation va enregistrer. Un total nul est refuse ici comme il le sera
 * cote serveur : un devis sans montant ne peut pas etre envoye.
 */
export function analyserLignes(saisies: readonly LigneSaisie[]): AnalyseLignes {
  if (saisies.length === 0) {
    return { lignes: [], total_cents: 0, erreur: "Ajoutez au moins une ligne au devis." };
  }
  if (saisies.length > MAX_LIGNES_DEVIS) {
    return { lignes: [], total_cents: 0, erreur: `Un devis comporte au plus ${MAX_LIGNES_DEVIS} lignes.` };
  }

  const lignes: LigneDevisPayload[] = [];
  let total = 0;
  for (const [index, saisie] of saisies.entries()) {
    const label = saisie.label.trim();
    if (label.length < 1 || label.length > 200) {
      return {
        lignes: [],
        total_cents: 0,
        erreur: `Ligne ${index + 1} : indiquez une description de 1 à 200 caractères.`,
      };
    }
    const quantite = quantiteArrondie(saisie.quantite);
    if (!Number.isFinite(quantite) || quantite <= 0 || quantite > QUANTITE_MAX) {
      return {
        lignes: [],
        total_cents: 0,
        erreur: `Ligne ${index + 1} : la quantité doit être supérieure à zéro.`,
      };
    }
    const prix = prixUnitaireCents(saisie.prixUnitaire);
    if (!Number.isFinite(prix) || prix < 0 || prix > PRIX_UNITAIRE_MAX_CENTS) {
      return {
        lignes: [],
        total_cents: 0,
        erreur: `Ligne ${index + 1} : indiquez un prix unitaire positif ou nul, en francs.`,
      };
    }
    total += Math.round(quantite * prix);
    lignes.push({ label, quantity: quantite, unit_price_cents: prix, sort_order: index });
  }

  if (total <= 0) {
    return {
      lignes,
      total_cents: total,
      erreur: "Le total du devis doit être strictement positif : au moins une ligne doit avoir un prix.",
    };
  }
  return { lignes, total_cents: total, erreur: null };
}

/**
 * Corps exact de `POST /api/admin/agency/devis` (relais console de
 * `POST /v1/admin/agency/devis` chez `mgs-vps`).
 *
 * `notes` vaut `null` quand le champ est vide : le schema l'accepte en
 * `nullish`, et l'absence de note ne doit pas partir comme une chaine vide.
 */
export function construireCorpsCreationDevis(params: {
  requestId: string;
  saisies: readonly LigneSaisie[];
  joursValidite: number;
  notes: string;
}): { corps: Record<string, unknown>; total_cents: number; erreur: string | null } {
  const analyse = analyserLignes(params.saisies);
  if (analyse.erreur) return { corps: {}, total_cents: 0, erreur: analyse.erreur };
  if (!Number.isInteger(params.joursValidite) || params.joursValidite < 1 || params.joursValidite > 365) {
    return { corps: {}, total_cents: 0, erreur: "La validité du devis doit valoir entre 1 et 365 jours." };
  }
  const notes = params.notes.trim();
  if (notes.length > 2000) {
    return { corps: {}, total_cents: 0, erreur: "Les notes du devis dépassent 2 000 caractères." };
  }
  return {
    corps: {
      request_id: params.requestId,
      lignes: analyse.lignes,
      jours_validite: params.joursValidite,
      notes: notes === "" ? null : notes,
    },
    total_cents: analyse.total_cents,
    erreur: null,
  };
}
