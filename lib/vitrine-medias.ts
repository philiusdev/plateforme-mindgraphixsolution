/**
 * Medias de la vitrine : les bornes de la fenetre de lecture et le seul chemin
 * de stockage qu'un fichier de vitrine peut avoir.
 *
 * ---------------------------------------------------------------------------
 * UNE FENETRE DE DATES, PAS UNE LISTE GLOBALE
 * ---------------------------------------------------------------------------
 * Le bucket `agency-showcase` range chaque envoi sous `AAAA-MM-JJ/uuid.ext`.
 * La console ne veut pas parcourir tout le bucket : elle veut retrouver les
 * images recentes pour en choisir une sans la renvoyer. La lecture se fait donc
 * dossier par dossier, du jour le plus recent au plus ancien, et s'arrete a la
 * borne `MEDIAS_MAX`.
 *
 * Le decoupage est aussi une protection : un bucket qui grandit pendant des
 * annees ne doit pas transformer un simple chargement d'ecran en listing
 * integral. Une fenetre par defaut de 30 jours couvre l'usage courant, et la
 * borne de 90 jours evite de faire dependre la latence de la duree demandee.
 *
 * ---------------------------------------------------------------------------
 * UNE SEULE DEFINITION DU CHEMIN ACCEPTABLE
 * ---------------------------------------------------------------------------
 * La suppression reçoit un chemin du navigateur. Ce module est la seule regle
 * qui dit a quoi ressemble un media de la vitrine : une journee, une uuid v4
 * minuscule et une extension connue. Un chemin hors de cette forme — `..`, un
 * slash initial, un autre dossier ou une autre extension — n'est jamais
 * transmis a Storage.
 */

export const BUCKET_MEDIAS_VITRINE = "agency-showcase";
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
