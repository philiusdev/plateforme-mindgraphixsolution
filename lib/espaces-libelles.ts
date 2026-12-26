/**
 * Libelles des cartes et lignes d'espaces clients.
 *
 * Le statut d'un espace (compte client), le statut d'un site lie et le suivi
 * interne d'un dossier sont trois signaux independants : les nommer avec le
 * meme mot laissait croire qu'ils mesuraient la meme chose. Ce module donne
 * a chacun son libelle affiche et son titre explicite, sans toucher aux
 * valeurs ni aux gestes qui les portent.
 *
 * Charte courte de nommage, valable dans toute la console :
 * - « Espace client » designe un tenant (le compte qui porte des sites) ;
 * - « Site » designe un site rattache a cet espace ;
 * - « Client » designe une personne ou un compte utilisateur, jamais un
 *   tenant absent ni un role ;
 * - « Boutique » designe uniquement un site dont le type est « boutique »,
 *   jamais un espace quelconque.
 * Un tenant absent se nomme donc « Espace client inconnu », pas « Client ».
 * Le role se nomme par la map ci-dessous : « Membre » pour `membre`, jamais
 * « Client », qui reste reserve a la personne.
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
 * Role d'un membre dans un espace, en une seule map.
 *
 * Les roles reels de mgs-vps sont `proprietaire` / `admin` / `membre` ; les
 * anciens codes `owner` / `customer` restent lus par compatibilite. Le role
 * `membre` se nomme « Membre » partout : « Client » designe la personne, pas
 * le droit qu'elle tient dans l'espace.
 */
export const LIBELLES_ROLE_ESPACE: Record<string, string> = {
  proprietaire: "Propriétaire",
  owner: "Propriétaire",
  admin: "Administrateur",
  membre: "Membre",
  customer: "Membre",
};

/**
 * Libelle affiche d'un role d'espace, ou `null` si le code est inconnu.
 * L'appelant garde son repli propre (texte recu, « Droit non lu »…).
 */
export function libelleRoleEspace(role: string | null | undefined): string | null {
  if (typeof role !== "string") return null;
  return LIBELLES_ROLE_ESPACE[role.trim()] ?? null;
}

/**
 * Prefixe du responsable selon son role reel.
 *
 * Un simple membre n'est pas un responsable au sens de la fiche : le libelle
 * dit « Premier membre rattache » quand le role est `membre` (ancien code
 * `customer` compris, comme l'autre libelle de role). Sans role exploitable,
 * le libelle historique « Responsable » reste en place, sans rien inventer.
 */
export function libellePrefixeResponsable(role: string | null | undefined): string {
  if (libelleRoleEspace(role) === "Membre") return "Premier membre rattaché";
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


/** Espace interne de l'agence : porte la vitrine et les demonstrations. */
export const SLUG_ESPACE_AGENCE = "mindgraphixsolution";

/** Vrai si le slug est celui de l'espace de l'agence (espaces internes/demos). */
export function estEspaceAgence(slug: string | null | undefined): boolean {
  return typeof slug === "string" && slug.trim().toLowerCase() === SLUG_ESPACE_AGENCE;
}
