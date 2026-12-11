/**
 * Identites des membres d'espace : resolution retiree de la console.
 *
 * Les membres sont lus et resolus par `mgs-vps` (route relayee
 * `/api/admin/membres`, qui renvoie l'adresse resolue). L'ancien cache local
 * et l'appel unitaire aux comptes ne vivent donc plus ici : plutot que de
 * renvoyer une adresse inventee ou perimee, chaque identite passee est
 * rendue `non_resolue`, l'etat deja prevu pour « pas encore resolue ».
 * Les constantes de bornes sont conservees pour les appelants historiques.
 */

/**
 * Identifiants lus dans le cache par tranche.
 *
 * Conservée pour compatibilite des imports historiques ; aucune lecture
 * n'est plus faite par ce module.
 */
export const IDENTITES_PAR_LECTURE_CACHE = 100;

/**
 * Appels de resolution par requete, tous membres confondus.
 *
 * Conservée pour compatibilite des imports historiques ; le plafond est
 * desormais celui de `mgs-vps`.
 */
export const PLAFOND_APPELS_IDENTITE = 120;

/**
 * Identites resolues par vague.
 *
 * Conservée pour compatibilite des imports historiques.
 */
export const IDENTITES_PAR_VAGUE = 12;

/** Etats possibles d'une identite, tels que l'onglet doit savoir les nommer. */
export type EtatIdentite = "connue" | "inconnue" | "non_resolue";

/** Ce que l'onglet sait d'une personne. */
export type IdentiteMembre = {
  email: string | null;
  confirmed: boolean | null;
  etat: EtatIdentite;
};

/**
 * Les identites d'une liste de membres d'espace, par `user_id`.
 *
 * Contrat conserve : une entree par identite demandee, jamais levee. Sans
 * acces aux comptes cote console, l'etat rendu est `non_resolue` pour toutes
 * : visible a l'ecran, jamais une adresse supposee.
 */
export async function resoudreIdentites(
  _clientIgnore: unknown,
  comptes: string[],
): Promise<Map<string, IdentiteMembre>> {
  const identites = new Map<string, IdentiteMembre>();
  for (const id of [...new Set(comptes.filter(Boolean))]) {
    identites.set(id, { email: null, confirmed: null, etat: "non_resolue" });
  }
  return identites;
}
