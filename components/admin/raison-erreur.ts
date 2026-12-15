/**
 * Traduit un echec de lecture en phrase affichable.
 *
 * Un `fetch` qui n'atteint pas le serveur leve un `TypeError` dont le libelle
 * vient du navigateur (« Failed to fetch », « Load failed »,
 * « NetworkError when attempting to fetch resource. ») : ni francais, ni utile
 * pour l'operateur. Il devient la phrase generique de connexion impossible,
 * celle que les ecrans `admin-login`, `admin-billing` et `admin-vitrine`
 * affichaient deja. Tout autre `Error` — notamment une erreur metier renvoyee
 * par le serveur et relevee telle quelle par l'appelant — garde son message
 * verbatim.
 */
export const MESSAGE_RESEAU_FR = "Connexion impossible. Vérifiez votre internet et réessayez.";

const ECHEC_FETCH_NAVIGATEUR = /failed to fetch|load failed|networkerror|fetch failed/i;

export function raisonDepuisErreur(erreur: unknown, defaut: string): string {
  if (erreur instanceof Error && erreur.message) {
    return ECHEC_FETCH_NAVIGATEUR.test(erreur.message) ? MESSAGE_RESEAU_FR : erreur.message;
  }
  return defaut;
}
