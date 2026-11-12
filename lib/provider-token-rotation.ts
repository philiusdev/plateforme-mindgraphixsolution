const JOUR_MS = 24 * 60 * 60 * 1000;

export const DUREE_ROTATION_JETON_JOURS = 90;
export const AVERTISSEMENT_ROTATION_JETON_JOURS = 7;

export type EtatRotationJeton =
  | { statut: "inconnue"; echeance: null; joursRestants: null }
  | { statut: "a_jour" | "bientot" | "expiree"; echeance: string; joursRestants: number };

export function calculerRotationJeton(
  verifieLe: string | null,
  maintenant = Date.now(),
): EtatRotationJeton {
  const origine = verifieLe ? Date.parse(verifieLe) : Number.NaN;
  if (!Number.isFinite(origine) || origine > maintenant + 5 * 60 * 1000) {
    return { statut: "inconnue", echeance: null, joursRestants: null };
  }

  const echeanceMs = origine + DUREE_ROTATION_JETON_JOURS * JOUR_MS;
  const joursRestants = Math.ceil((echeanceMs - maintenant) / JOUR_MS);
  return {
    statut: joursRestants <= 0
      ? "expiree"
      : joursRestants <= AVERTISSEMENT_ROTATION_JETON_JOURS
        ? "bientot"
        : "a_jour",
    echeance: new Date(echeanceMs).toISOString(),
    joursRestants,
  };
}
