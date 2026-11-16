/**
 * L'age des jetons fournisseurs GitHub et Vercel.
 *
 * ---------------------------------------------------------------------------
 * POURQUOI CE MODULE
 * ---------------------------------------------------------------------------
 * La politique de securite prevoit une rotation des jetons d'integration tous
 * les 90 jours, verifiee cote serveur via `verified_at` (la derniere
 * verification reussie chez le fournisseur), un avertissement dans les
 * 7 derniers jours, et un etat « inconnue » quand la date manque. Ce module
 * est l'UNIQUE definition de cette regle : le serveur l'importe pour les
 * alertes de la cloche, la console pour le compte et le lien de la vue
 * d'ensemble. Une seconde copie finirait par diverger.
 *
 * Aucun jeton ne transite ici, uniquement des metadonnees publiques :
 * provider, account_login, verified_at — la meme forme que
 * `CompteFournisseurPublic`. Rien n'est persiste nulle part.
 */

/** Echeance de rotation imposee par la politique de securite. */
export const AGE_ROTATION_JETON_FOURNISSEUR_JOURS = 90;
/** Fenetre d'avertissement avant l'echeance. */
export const PREAVIS_RENOUVELLEMENT_JETON_JOURS = 7;

export type StatutAncienneteJeton = "valide" | "proche" | "depassee" | "inconnue";

export type AncienneteJeton = {
  statut: StatutAncienneteJeton;
  /** Nombre entier de jours depuis la derniere verification, jamais negatif. */
  joursDepuisVerification: number | null;
  /** Jours avant l'echeance des 90 jours ; negatif quand elle est depassee. */
  joursAvantEcheance: number | null;
};

const MILLISECONDE_PAR_JOUR = 24 * 60 * 60 * 1000;

/**
 * L'anciennete d'un jeton, depuis sa derniere verification chez le fournisseur.
 *
 * Une date absente ou illisible rend « inconnue » — jamais une fausse alerte,
 * jamais zero : on ne sait pas, et pretendre l'inverse a gele des cles
 * "fraiches" en vrai et envoye des alertes fausses en faux. Une date dans le
 * futur est ramenee a zero jour : une horloge decallee ne doit pas produire un
 * compte negatif ni faire passer un jeton pour plus jeune qu'il n'est.
 */
export function evaluerAncienneteJeton(
  verifieLe: string | null | undefined,
  maintenant: number = Date.now(),
): AncienneteJeton {
  if (typeof verifieLe !== "string" || !verifieLe.trim()) {
    return { statut: "inconnue", joursDepuisVerification: null, joursAvantEcheance: null };
  }
  const temps = Date.parse(verifieLe);
  if (!Number.isFinite(temps)) {
    return { statut: "inconnue", joursDepuisVerification: null, joursAvantEcheance: null };
  }
  const maintenantValide = Number.isFinite(maintenant) ? maintenant : Date.now();
  const joursDepuisVerification = Math.max(0, Math.floor((maintenantValide - temps) / MILLISECONDE_PAR_JOUR));
  const joursAvantEcheance = AGE_ROTATION_JETON_FOURNISSEUR_JOURS - joursDepuisVerification;
  if (joursAvantEcheance <= 0) {
    return { statut: "depassee", joursDepuisVerification, joursAvantEcheance };
  }
  if (joursAvantEcheance <= PREAVIS_RENOUVELLEMENT_JETON_JOURS) {
    return { statut: "proche", joursDepuisVerification, joursAvantEcheance };
  }
  return { statut: "valide", joursDepuisVerification, joursAvantEcheance };
}

export type CompteJetonFournisseur = {
  provider: string;
  account_login: string;
  verified_at: string | null;
};

export type JetonASurveiller<T extends CompteJetonFournisseur> = T & {
  anciennete: AncienneteJeton;
};

/**
 * Les comptes dont le jeton demande une action : echeance proche, depassee, ou
 * date inconnue. Les comptes valides sont filtres — c'est ce qui permet a
 * l'appelant de construire un compte et une liste d'alerte sans re-decider.
 * L'ordre d'origine est conserve (deja trie par l'appelant si besoin).
 */
export function jetonsASurveiller<T extends CompteJetonFournisseur>(
  comptes: readonly T[],
  maintenant: number = Date.now(),
): JetonASurveiller<T>[] {
  const aSurveiller: JetonASurveiller<T>[] = [];
  for (const compte of comptes) {
    const anciennete = evaluerAncienneteJeton(compte.verified_at, maintenant);
    if (anciennete.statut === "valide") continue;
    aSurveiller.push({ ...compte, anciennete });
  }
  return aSurveiller;
}

/** Nom humain du fournisseur, pour les libelles et details. */
export function nomFournisseur(provider: string): string {
  return provider === "github" ? "GitHub" : provider === "vercel" ? "Vercel" : provider;
}
