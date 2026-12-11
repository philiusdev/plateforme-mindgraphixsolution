/**
 * Corps des routes dont aucun endpoint mgs-vps ne porte l'equivalent.
 *
 * Separe de la construction de la reponse pour rester testable sans le
 * runtime Next : le test verifie le code, le statut et l'absence de donnee
 * sensible, pas `NextResponse`.
 *
 * Le statut est 501 (Not Implemented) et non 503 : la fonctionnalite
 * n'existe pas chez mgs-vps aujourd'hui, ce n'est pas une panne transitoire
 * que l'appelant devrait reessayer dans quelques minutes. Le corps dit
 * explicitement quoi est indisponible, pourquoi, et par quoi la console
 * remplace la lecture quand un remplacement administrateur existe. Aucune
 * valeur n'est inventee pour remplir le contrat historique.
 */

export const STATUT_ENDPOINT_ABSENT = 501;

export type EndpointAbsent = {
  /** Code stable, lisible par un appelant programme. */
  code: string;
  /** Pourquoi la lecture est indisponible, en clair. */
  raison: string;
  /** Remplacement reel quand il existe (route console), sinon absent. */
  remplacement?: string;
};

export function corpsEndpointAbsent(endpoint: EndpointAbsent): {
  error: string;
  code: string;
  detail: string;
  remplacement?: string;
} {
  return {
    error: "Endpoint indisponible : aucun équivalent sur mgs-vps.",
    code: endpoint.code,
    detail: endpoint.raison,
    ...(endpoint.remplacement ? { remplacement: endpoint.remplacement } : {}),
  };
}
