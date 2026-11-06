import Image from "next/image";
import type { ReactElement } from "react";

import { SecurityMatrix } from "@/components/admin/security-matrix";

export type ChargementConsoleProps = {
  titre?: string;
  description?: string;
  detail?: string;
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
  detail,
  variante = "panneau",
}: ChargementConsoleProps): ReactElement {
  return (
    <div
      className={`ui-chargement ui-chargement--${variante}`}
      role="status"
      aria-live="polite"
      aria-atomic="true">
      {variante === "plein" ? <SecurityMatrix inline /> : null}
      <div className="ui-chargement-marque" aria-hidden="true">
        <span className="ui-chargement-orbite ui-chargement-orbite--externe">
          <span />
        </span>
        <span className="ui-chargement-orbite ui-chargement-orbite--interne">
          <span />
        </span>
        <span className="ui-chargement-medaillon">
          <Image
            src="/images/logo-mark.png"
            alt=""
            width={368}
            height={400}
            priority={variante === "plein"}
            className="ui-chargement-logo"
          />
        </span>
      </div>
      <div className="ui-chargement-texte">
        <p className="ui-chargement-titre">{titre}</p>
        {description ? <p className="ui-chargement-description">{description}</p> : null}
      </div>
      <span className="ui-chargement-barre" aria-hidden="true">
        <span />
      </span>
      {detail ? <p className="ui-chargement-detail">{detail}</p> : null}
    </div>
  );
}
