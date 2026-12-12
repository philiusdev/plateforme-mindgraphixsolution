/**
 * Libelles des cartes et lignes d'espaces clients.
 *
 * Le statut d'un espace (compte client), le statut d'un site lie et le suivi
 * interne d'un dossier sont trois signaux independants : les nommer avec le
 * meme mot laissait croire qu'ils mesuraient la meme chose. Ce module donne
 * a chacun son libelle affiche et son titre explicite, sans toucher aux
 * valeurs ni aux gestes qui les portent.
 */

/** Libelle visible du selecteur de suivi interne dans les listes. */
export const LIBELLE_SUIVI_INTERNE_DOSSIER = "Suivi interne du dossier";

/** Ce que le suivi mesure, affiche en aide discrete et au survol. */
export const TITRE_SUIVI_INTERNE_DOSSIER =
  "Statut de travail de l’équipe — ne dépend pas de la connexion du client";

/** Titre du badge traduit du statut du compte espace. */
export const TITRE_STATUT_COMPTE_ESPACE = "Statut du compte espace";

/** Titre du badge traduit du statut d'un site lie a l'espace. */
export const TITRE_STATUT_SITE_LIE = "Statut du site";

/** Titre de la date de creation affichee dans la colonne dediee. */
export const TITRE_DATE_CREATION_ESPACE = "Date de création de l’espace";

/**
 * Prefixe du responsable selon son role reel.
 *
 * Un simple membre n'est pas un responsable au sens de la fiche : le libelle
 * dit « Premier membre rattache » quand le role est `membre` (ancien code
 * `customer` compris, comme l'autre libelle de role). Sans role exploitable,
 * le libelle historique « Responsable » reste en place, sans rien inventer.
 */
export function libellePrefixeResponsable(role: string | null | undefined): string {
  if (role === "membre" || role === "customer") return "Premier membre rattaché";
  return "Responsable";
}

/**
 * Statut d'un site lie, traduit quand le vocabulaire connu le permet.
 *
 * `active` et `suspended` sont les deux valeurs connues du contrat des
 * espaces ; toute autre valeur garde son texte d'origine plutot que
 * d'etre masquee ou inventee.
 */
export function libelleStatutSiteLie(statut: string | null | undefined): string | null {
  const texte = typeof statut === "string" ? statut.trim() : "";
  if (!texte) return null;
  if (texte === "active") return "Actif";
  if (texte === "suspended") return "Suspendu";
  return texte;
}

/**
 * Date de creation prefixee, pour ne pas la confondre avec une activite.
 *
 * Une date absente arrive ici deja rendue (« Jamais » par l'utilitaire de
 * dates) : elle se montre telle quelle, sans prefixe qui dirait « Cree le
 * Jamais ».
 */
export function libelleDateCreationEspace(dateAffichee: string): string {
  const texte = typeof dateAffichee === "string" ? dateAffichee.trim() : "";
  if (!texte || texte === "Jamais" || texte === "—") return texte || "—";
  return `Créé le ${texte}`;
}
