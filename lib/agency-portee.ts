/**
 * Filtre de portee des demandes d'agence : la frontiere d'isolation entre
 * espaces clients.
 *
 * Module isole et pur pour que le contrat se verifie en test sans monter
 * de base ni de session.
 */

/**
 * `portee === null` designe un administrateur plateforme, qui voit tout ; un
 * tableau ferme la liste aux espaces nommes. Un espace etranger rend le
 * filtre vide : la demande n'existe pas pour l'agent.
 */
export function filtrerDemandesSelonPortee<T extends { tenant_id: string }>(
  lignes: readonly T[],
  portee: readonly string[] | null,
): T[] {
  if (!portee) return [...lignes];
  return lignes.filter((demande) => portee.includes(demande.tenant_id));
}
