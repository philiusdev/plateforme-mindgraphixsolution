import Image from "next/image";
import type { ReactElement } from "react";

export type ChargementConsoleProps = {
  titre?: string;
  description?: string;
  detail?: string;
  variante?: "plein" | "panneau" | "compact";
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
