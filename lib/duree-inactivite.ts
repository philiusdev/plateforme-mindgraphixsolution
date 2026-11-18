/**
 * Duree d'inactivite partagee entre serveur et navigateur.
 *
 * Ce fichier ne contient AUCUNE dependance (pas de `node:crypto`, pas de
 * next/server) : il est importe par la garde cote serveur
 * (`lib/admin-session-idle.ts`) et par le bandeau d'expiration cote client
 * pour afficher la meme duree. Deux constantes decomptees main en main
 * finiraient par diverger ; un bandeau qui annonce « 60 minutes » alors que
 * le serveur impose 30 aurait double, en pratique sans preavis.
 */

/** Minutes sans appel autorise avant la fermeture automatique de session. */
export const DUREE_INACTIVITE_MINUTES = 60;
