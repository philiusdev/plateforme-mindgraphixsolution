import { useSyncExternalStore } from "react";

/**
 * L'etat reseau du navigateur, pour suspendre ce qui parle au serveur.
 *
 * `navigator.onLine` ne prouve pas qu'Internet repond — un portail captif le
 * laisse a `true` — mais son contraire est fiable : quand il vaut `false`, la
 * requete ne partira pas. C'est ce cas que la console doit annoncer, parce
 * qu'une actualisation qui echoue toutes les minutes ressemble a une panne de
 * la plateforme alors que le poste est simplement deconnecte.
 *
 * `useSyncExternalStore` et non un `useState` alimente par deux ecouteurs : le
 * navigateur est la source de verite, et la lecture initiale doit etre celle de
 * l'environnement client sans risquer un desaccord d'hydratation. Le serveur ne
 * connait pas le reseau du poste et repond donc « connecte » ; l'ecran de
 * chargement ne rend rien qui en depende avant que le tableau de bord arrive.
 */
function abonner(callback: () => void): () => void {
  window.addEventListener("online", callback);
  window.addEventListener("offline", callback);
  return () => {
    window.removeEventListener("online", callback);
    window.removeEventListener("offline", callback);
  };
}

export function useEnLigne(): boolean {
  return useSyncExternalStore(
    abonner,
    () => navigator.onLine,
    () => true,
  );
}
