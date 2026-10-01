import type { ReactElement, ReactNode } from "react";

import type { Ton } from "./tableau";

/**
 * Tuile de statistique.
 *
 * Les onglets du tableau de bord avaient chacun leurs quatre `.metric`, donc
 * seize fois le meme libelle, la meme valeur et la meme precision — et seize
 * fois l'occasion d'en oublier une. Ici la tuile tient les trois, dans le meme
 * ordre de lecture que `.metric`, mais seule et reutilisable n'importe ou dans
 * la console.
 *
 * `precision` porte la reserve — « estimation », « sur les 30 derniers jours » —
 * dans la couleur secondaire : c'est elle qui empeche un chiffre arrondi de se
 * lire comme un compte exact.
 */
export function Statistique({
  libelle,
  valeur,
  precision,
  ton = "neutre",
}: {
  libelle: string;
  valeur: ReactNode;
  precision?: string;
  ton?: Ton;
}): ReactElement {
  return (
    <div className="ui-stat" data-ton={ton}>
      <p className="ui-stat-libelle">{libelle}</p>
      <p className="ui-stat-valeur">{valeur}</p>
      {precision ? <p className="ui-stat-precision">{precision}</p> : null}
    </div>
  );
}