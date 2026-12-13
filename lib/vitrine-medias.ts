
export const JOURS_MEDIAS_DEFAUT = 30;
export const JOURS_MEDIAS_MAX = 90;
export const MEDIAS_MAX = 200;

export type MediaVitrine = {
  nom: string;
  chemin: string;
  url: string;
  taille: number;
  modifie: string | null;
};

/**
 * Forme exacte d'un fichier envoye par la route existante :
 * `AAAA-MM-JJ/uuid.ext`, extension en minuscules et uuid v4 minuscule.
 */
const MOTIF_MEDIA =
  /^\d{4}-\d{2}-\d{2}\/[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}\.(jpg|png|webp|avif)$/;

/**
 * Ramene la duree demandee dans la fenetre autorisee.
 *
 * Une valeur illisible ou absente prend le defaut ; une valeur numerique est
 * tronquee puis bornee. Une chaine vide n'est pas zero : elle vaut absence.
 */
export function normaliserJoursMedias(valeur: unknown): number {
  const nombre =
    typeof valeur === "number"
      ? valeur
      : typeof valeur === "string" && valeur.trim() !== ""
        ? Number(valeur)
        : Number.NaN;

  if (!Number.isFinite(nombre)) return JOURS_MEDIAS_DEFAUT;
  return Math.min(JOURS_MEDIAS_MAX, Math.max(1, Math.trunc(nombre)));
}

/**
 * Dossiers de la fenetre, du plus recent au plus ancien.
 *
 * Les dates sont calculees en UTC : le dossier ecrit par la route d'envoi vient
 * de `toISOString()`, donc le passage a minuit doit etre celui de UTC et non
 * celui du serveur ou du navigateur.
 */
export function datesMedias(jours: number, maintenant: Date = new Date()): string[] {
  const total = normaliserJoursMedias(jours);
  const reference = new Date(
    Number.isFinite(maintenant.getTime()) ? maintenant.getTime() : Date.now(),
  );
  const dates: string[] = [];

  for (let decalage = 0; decalage < total; decalage += 1) {
    dates.push(reference.toISOString().slice(0, 10));
    reference.setUTCDate(reference.getUTCDate() - 1);
  }

  return dates;
}

/** Vrai uniquement pour un chemin de media accepte par la route d'envoi. */
export function estCheminMediaValide(chemin: unknown): chemin is string {
  return typeof chemin === "string" && MOTIF_MEDIA.test(chemin);
}
