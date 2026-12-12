/**
 * Durees de session partagees entre serveur et navigateur.
 *
 * Ce fichier ne contient AUCUNE dependance (pas de `node:crypto`, pas de
 * next/server) : il est importe par la garde cote serveur
 * (`lib/admin-session-idle.ts`) et par le bandeau d'expiration cote client
 * pour afficher la meme duree. Deux constantes decomptees main en main
 * finiraient par diverger ; un bandeau qui annonce « 720 minutes » alors que
 * le serveur impose autre chose aurait double, en pratique sans preavis.
 *
 * ---------------------------------------------------------------------------
 * LES DEUX BORNES CONVERGENT A 12 HEURES (choix du proprietaire, 12/12)
 * ---------------------------------------------------------------------------
 * - inactivite glissante : 12 heures sans appel autorise ferment la session ;
 * - plafond absolu : 12 heures depuis le debut de session, jamais repousse
 *   par un rafraichissement d'activite.
 *
 * Les deux bornes valent donc la meme duree et la borne effective est leur
 * minimum : la session se ferme au plus tard douze heures apres son debut,
 * et une session restee sans activite ne survit pas non plus au-dela de
 * douze heures. L'allongement de l'inactivite (60 min -> 12 h) sert une
 * session ouverte puis laissee de cote jusqu'a son plafond absolu ; il ne
 * permet jamais de depasser ce plafond. C'est un compromis de securite
 * assume par le proprietaire : une console ouverte laisse une preuve
 * d'activite valable bien plus longtemps qu'auparavant.
 */

/** Minutes sans appel autorise avant la fermeture automatique de session. */
export const DUREE_INACTIVITE_MINUTES = 12 * 60;

/** Plafond absolu, en minutes, depuis le debut de la session. */
export const DUREE_SESSION_MAX_MINUTES = 12 * 60;

/**
 * Temps restant estime avant la fermeture la plus proche.
 *
 * Le minimum des deux echeances reelles : inactivite restante (a partir de
 * la derniere activite connue) et plafond absolu restant (a partir du debut
 * de session connu cote serveur). Une borne inconnue (`null`) est ignoree ;
 * `null` seulement si aucune des deux n'est connue. Le resultat peut etre
 * negatif ou nul quand l'echeance estimee est passee.
 */
export function tempsRestantMinimalMs(
  maintenant: number,
  derniereActiviteMs: number | null,
  debutSessionMs: number | null,
): number | null {
  const bornes: number[] = [];
  if (derniereActiviteMs !== null) {
    bornes.push(derniereActiviteMs + DUREE_INACTIVITE_MINUTES * 60_000 - maintenant);
  }
  if (debutSessionMs !== null) {
    bornes.push(debutSessionMs + DUREE_SESSION_MAX_MINUTES * 60_000 - maintenant);
  }
  return bornes.length > 0 ? Math.min(...bornes) : null;
}
