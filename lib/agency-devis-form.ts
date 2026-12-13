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
  /** Remise de ligne en %, saisie texte libre ; absente ou vide = aucune remise envoyee. */
  remisePct?: string;
  /** Taux de TVA de ligne en %, saisie texte libre ; absent ou vide = aucun taux envoye. */
  tauxTvaPct?: string;
  /** Prestation choisie dans le selecteur, quand la liste a repondu ; jamais envoyee au serveur. */
  prestationId?: string;
};

export type LigneDevisPayload = {
  label: string;
  quantity: number;
  unit_price_cents: number;
  sort_order: number;
  remise_pct?: number;
  taux_tva_pct?: number;
};

/** Une prestation du catalogue relue defensivement pour le selecteur du formulaire. */
export type PrestationDevis = {
  id: string;
  code: string;
  title: string;
  price_cents: number | null;
  currency: string;
  turnaround_hours: number | null;
};

/** Le detail d'une ligne dans l'apercu : brut, net apres remise de ligne, assiette TVA et TVA. */
export type DetailLigneDevis = {
  montant_brut_cents: number;
  remise_pct: number;
  taux_tva_pct: number;
  montant_net_cents: number;
  base_tva_cents: number;
  tva_cents: number;
};

export type AnalyseLignes = {
  lignes: LigneDevisPayload[];
  detail_lignes: DetailLigneDevis[];
  sous_total_cents: number;
  remise_globale_cents: number;
  total_tva_cents: number;
  total_ttc_cents: number;
  /** Total TTC d'apercu : meme cle que l'ancien total, qui valait le total sans taux. */
  total_cents: number;
  erreur: string | null;
};

export const MAX_LIGNES_DEVIS = 30;
const PRIX_UNITAIRE_MAX_CENTS = 10_000_000_000;
const QUANTITE_MAX = 1_000_000;
const CONDITIONS_PAIEMENT_MAX = 2000;
const DELAI_LIVRAISON_MAX_JOURS = 3650;

/** Bornes d'un pourcentage saisi : une remise ou un taux ne sort pas de 0 a 100 %. */
function tauxValide(valeur: number): boolean {
  return Number.isFinite(valeur) && valeur >= 0 && valeur <= 100;
}

/**
 * Taux saisi en texte libre (« 12,5 » compris).
 *
 * Vide ou absent vaut 0 pour l'apercu mais reste absent du corps envoye :
 * un backend ancien recoit alors exactement l'ancien payload, sans cle
 * `remise_pct` ni `taux_tva_pct` qu'il ne connait pas.
 */
function tauxSaisi(valeur: string | undefined): number {
  if (valeur === undefined || valeur.trim() === "") return 0;
  const nettoye = valeur.trim().replace(",", ".");
  return nettoye === "" ? Number.NaN : Number(nettoye);
}

/** Un montant en centimes diminue de `pct` pour cent, arrondi a l'entier comme le serveur. */
function montantDiminue(montantCents: number, pct: number): number {
  return Math.round((montantCents * (100 - pct)) / 100);
}

/** La part en % d'un montant, arrondie a l'entier comme le serveur. */
function montantEnPct(montantCents: number, pct: number): number {
  return Math.round((montantCents * pct) / 100);
}

export function nouvelleLigneSaisie(): LigneSaisie {
  return { label: "", quantite: "1", prixUnitaire: "", remisePct: "", tauxTvaPct: "" };
}

/**
 * Prestations relues pour le selecteur, depuis chaque forme de reponse connue.
 *
 * Le relais existant (`GET /api/admin/agency/config`) renvoie le catalogue sous
 * `catalogue.services` ; une liste dediee repondrait `{ services }` ou le
 * tableau nu. Toute autre forme, et toute ligne sans identifiant ni titre,
 * donne une liste vide ou ampute : le formulaire retombe alors sur la saisie
 * libre, sans erreur affichee, plutot que de proposer une prestation fausse.
 */
export function lirePrestationsDevis(corps: unknown): PrestationDevis[] {
  if (!corps || typeof corps !== "object") return [];
  const enveloppe = corps as Record<string, unknown>;
  const catalogue = enveloppe.catalogue && typeof enveloppe.catalogue === "object"
    ? (enveloppe.catalogue as Record<string, unknown>)
    : null;
  const brutes = Array.isArray(corps)
    ? corps
    : Array.isArray(enveloppe.services)
      ? enveloppe.services
      : Array.isArray(enveloppe.prestations)
        ? enveloppe.prestations
        : catalogue && Array.isArray(catalogue.services)
          ? catalogue.services
          : [];
  const prestations: PrestationDevis[] = [];
  for (const element of brutes) {
    if (!element || typeof element !== "object") continue;
    const ligne = element as Record<string, unknown>;
    const id = typeof ligne.id === "string" ? ligne.id.trim() : "";
    const title = typeof ligne.title === "string" ? ligne.title.trim() : "";
    if (!id || !title) continue;
    const prix = typeof ligne.price_cents === "number" && Number.isFinite(ligne.price_cents)
      ? Math.round(ligne.price_cents)
      : null;
    const delai = typeof ligne.turnaround_hours === "number" && Number.isFinite(ligne.turnaround_hours)
      ? ligne.turnaround_hours
      : null;
    prestations.push({
      id,
      code: typeof ligne.code === "string" ? ligne.code.trim() : "",
      title,
      price_cents: prix,
      currency: typeof ligne.currency === "string" && ligne.currency.trim() ? ligne.currency.trim() : "XOF",
      turnaround_hours: delai,
    });
  }
  return prestations;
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

/**
 * Montant net d'une ligne saisie, apres sa remise de ligne, ou `null` si la
 * saisie ne permet pas encore de le calculer. Sans remise saisie, c'est le
 * montant brut historique (quantite x prix unitaire).
 */
export function montantLigneCents(ligne: LigneSaisie): number | null {
  const quantite = quantiteArrondie(ligne.quantite);
  const prix = prixUnitaireCents(ligne.prixUnitaire);
  const remise = tauxSaisi(ligne.remisePct);
  if (!Number.isFinite(quantite) || quantite <= 0 || !Number.isFinite(prix) || prix < 0) return null;
  if (!tauxValide(remise)) return null;
  return montantDiminue(Math.round(quantite * prix), remise);
}

/**
 * Valide les lignes saisies et calcule l'apercu des totaux, ligne par ligne.
 *
 * Formules, a l'identique du serveur (arrondis a l'entier en centimes) :
 *
 *   brut            = arrondi(quantite x prix unitaire en centimes)
 *   net ligne       = arrondi(brut x (1 - remise ligne / 100))
 *   sous-total      = somme des nets
 *   assiette ligne  = arrondi(net x (1 - remise globale / 100))   [remise globale proratisée]
 *   remise globale  = sous-total - somme des assiettes
 *   TVA ligne       = arrondi(assiette x taux TVA ligne / 100)
 *   TTC             = somme des assiettes + somme des TVA par ligne
 *
 * Sans aucun taux saisi, l'assiette vaut le net et la TVA vaut 0 : le total
 * retombe sur l'ancien total brut, a l'identique. L'apercu ne fait pas foi :
 * la creation renvoie le total recalcule par le serveur, qui gagne en cas
 * d'ecart d'arrondi d'un centime.
 */
export function analyserLignes(saisies: readonly LigneSaisie[], remiseGlobalePct?: string): AnalyseLignes {
  const vide = (erreur: string): AnalyseLignes => ({
    lignes: [],
    detail_lignes: [],
    sous_total_cents: 0,
    remise_globale_cents: 0,
    total_tva_cents: 0,
    total_ttc_cents: 0,
    total_cents: 0,
    erreur,
  });
  if (saisies.length === 0) return vide("Ajoutez au moins une ligne au devis.");
  if (saisies.length > MAX_LIGNES_DEVIS) {
    return vide(`Un devis comporte au plus ${MAX_LIGNES_DEVIS} lignes.`);
  }
  const remiseGlobale = tauxSaisi(remiseGlobalePct);
  if (!tauxValide(remiseGlobale)) {
    return vide("La remise globale doit valoir entre 0 et 100 %.");
  }

  const lignes: LigneDevisPayload[] = [];
  const detail_lignes: DetailLigneDevis[] = [];
  let sousTotal = 0;
  let sommeAssiettes = 0;
  let totalTva = 0;
  for (const [index, saisie] of saisies.entries()) {
    const label = saisie.label.trim();
    if (label.length < 1 || label.length > 200) {
      return vide(`Ligne ${index + 1} : indiquez une description de 1 à 200 caractères.`);
    }
    const quantite = quantiteArrondie(saisie.quantite);
    if (!Number.isFinite(quantite) || quantite <= 0 || quantite > QUANTITE_MAX) {
      return vide(`Ligne ${index + 1} : la quantité doit être supérieure à zéro.`);
    }
    const prix = prixUnitaireCents(saisie.prixUnitaire);
    if (!Number.isFinite(prix) || prix < 0 || prix > PRIX_UNITAIRE_MAX_CENTS) {
      return vide(`Ligne ${index + 1} : indiquez un prix unitaire positif ou nul, en francs.`);
    }
    const remise = tauxSaisi(saisie.remisePct);
    if (!tauxValide(remise)) {
      return vide(`Ligne ${index + 1} : la remise doit valoir entre 0 et 100 %.`);
    }
    const tauxTva = tauxSaisi(saisie.tauxTvaPct);
    if (!tauxValide(tauxTva)) {
      return vide(`Ligne ${index + 1} : le taux de TVA doit valoir entre 0 et 100 %.`);
    }
    const brut = Math.round(quantite * prix);
    const net = montantDiminue(brut, remise);
    const assiette = montantDiminue(net, remiseGlobale);
    const tva = montantEnPct(assiette, tauxTva);
    sousTotal += net;
    sommeAssiettes += assiette;
    totalTva += tva;
    detail_lignes.push({
      montant_brut_cents: brut,
      remise_pct: remise,
      taux_tva_pct: tauxTva,
      montant_net_cents: net,
      base_tva_cents: assiette,
      tva_cents: tva,
    });
    lignes.push({
      label,
      quantity: quantite,
      unit_price_cents: prix,
      sort_order: index,
      // Cle envoyee seulement si l'agent a saisi un taux : un backend ancien
      // recoit alors exactement l'ancien payload de ligne.
      ...(saisie.remisePct?.trim() ? { remise_pct: remise } : {}),
      ...(saisie.tauxTvaPct?.trim() ? { taux_tva_pct: tauxTva } : {}),
    });
  }

  const totalTtc = sommeAssiettes + totalTva;
  const synthese = {
    detail_lignes,
    sous_total_cents: sousTotal,
    remise_globale_cents: sousTotal - sommeAssiettes,
    total_tva_cents: totalTva,
    total_ttc_cents: totalTtc,
    total_cents: totalTtc,
  };
  if (sousTotal <= 0 || totalTtc <= 0) {
    return {
      lignes,
      ...synthese,
      erreur: "Le total du devis doit être strictement positif : au moins une ligne doit avoir un prix.",
    };
  }
  return { lignes, ...synthese, erreur: null };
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
  remiseGlobalePct?: string;
  conditionsPaiement?: string;
  delaiLivraisonJours?: string;
  acomptePct?: string;
}): { corps: Record<string, unknown>; total_cents: number; erreur: string | null } {
  const analyse = analyserLignes(params.saisies, params.remiseGlobalePct);
  if (analyse.erreur) return { corps: {}, total_cents: 0, erreur: analyse.erreur };
  if (!Number.isInteger(params.joursValidite) || params.joursValidite < 1 || params.joursValidite > 365) {
    return { corps: {}, total_cents: 0, erreur: "La validité du devis doit valoir entre 1 et 365 jours." };
  }
  const notes = params.notes.trim();
  if (notes.length > 2000) {
    return { corps: {}, total_cents: 0, erreur: "Les notes du devis dépassent 2 000 caractères." };
  }
  // Champs enrichis facultatifs : une cle n'est ajoutee que si l'agent l'a
  // saisie. Vide signifie absent, jamais 0 envoye a un backend ancien.
  const enrichi: Record<string, unknown> = {};
  if (params.remiseGlobalePct?.trim()) {
    const remiseGlobale = tauxSaisi(params.remiseGlobalePct);
    if (!tauxValide(remiseGlobale)) {
      return { corps: {}, total_cents: 0, erreur: "La remise globale doit valoir entre 0 et 100 %." };
    }
    enrichi.remise_globale_pct = remiseGlobale;
  }
  const conditions = (params.conditionsPaiement ?? "").trim();
  if (conditions) {
    if (conditions.length > CONDITIONS_PAIEMENT_MAX) {
      return { corps: {}, total_cents: 0, erreur: "Les conditions de paiement dépassent 2 000 caractères." };
    }
    enrichi.conditions_paiement = conditions;
  }
  if (params.delaiLivraisonJours?.trim()) {
    const delai = Number(params.delaiLivraisonJours.trim().replace(",", "."));
    if (!Number.isInteger(delai) || delai < 0 || delai > DELAI_LIVRAISON_MAX_JOURS) {
      return { corps: {}, total_cents: 0, erreur: "Le délai de livraison doit être un nombre entier de jours, entre 0 et 3 650." };
    }
    enrichi.delai_livraison_jours = delai;
  }
  if (params.acomptePct?.trim()) {
    const acompte = tauxSaisi(params.acomptePct);
    if (!tauxValide(acompte)) {
      return { corps: {}, total_cents: 0, erreur: "L'acompte doit valoir entre 0 et 100 %." };
    }
    enrichi.acompte_pct = acompte;
  }
  return {
    corps: {
      request_id: params.requestId,
      lignes: analyse.lignes,
      jours_validite: params.joursValidite,
      notes: notes === "" ? null : notes,
      ...enrichi,
    },
    total_cents: analyse.total_cents,
    erreur: null,
  };
}
