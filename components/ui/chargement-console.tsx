import type { ReactElement } from "react";

export type ChargementConsoleProps = {
  titre?: string;
  description?: string;
  /**
   * `plein`   : page entiere, pendant une redirection ou un chargement initial.
   * `panneau` : contenu d'un onglet ou d'une carte, avec cadre.
   * `compact` : carte de connexion ou zone etroite.
   * `ligne`   : bandeau horizontal pour une section ou une liste.
   * `mini`    : etat inline pour une barre d'outils ou un bouton.
   */
  variante?: "plein" | "panneau" | "compact" | "ligne" | "mini";
};

export function ChargementConsole({
  titre = "Chargement en cours",
  description,
  variante = "panneau",
}: ChargementConsoleProps): ReactElement {
  return (
    <div
      className={`ui-chargement ui-chargement--${variante}`}
      role="status"
      aria-live="polite"
      aria-atomic="true"
      aria-busy="true">
      <span className="ui-spinner ui-spinner--console" aria-hidden="true" />
      <div className="ui-chargement-texte">
        <p className="ui-chargement-titre">{titre}</p>
        {description ? <p className="ui-chargement-description">{description}</p> : null}
      </div>
    </div>
  );
}
