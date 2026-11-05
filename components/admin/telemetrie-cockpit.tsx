"use client";

import { useEffect, useState } from "react";

const HORLOGE_UTC = new Intl.DateTimeFormat("fr-FR", {
  timeZone: "UTC",
  hour: "2-digit",
  minute: "2-digit",
  second: "2-digit",
  hour12: false,
});

/**
 * La bande de telemetrie du cockpit.
 *
 * Elle ne fabrique aucune mesure : l'heure est lue sur l'horloge du poste, la
 * liaison et la latence viennent de l'entete, et la cadence est celle de
 * l'actualisation automatique deja choisie par l'operateur. Trois informations
 * reelles, donc, et pas un decor qui afficherait des chiffres inventes.
 *
 * Le bloc est `aria-hidden` : une horloge qui change chaque seconde dans une
 * region lue par un lecteur d'ecran serait du bruit. L'etat de la plateforme
 * reste annonce par le temoin de l'entete, qui a deja son libelle accessible.
 */
export function TelemetrieCockpit({
  enLigne,
  latenceMs,
  autoActif,
  intervalleAuto,
}: {
  enLigne: boolean;
  latenceMs: number | null;
  autoActif: boolean;
  intervalleAuto: number;
}) {
  const [heure, setHeure] = useState<string | null>(null);

  useEffect(() => {
    function battement() {
      setHeure(HORLOGE_UTC.format(new Date()));
    }

    battement();
    const minuteur = window.setInterval(battement, 1000);
    return () => window.clearInterval(minuteur);
  }, []);

  const etatLiaison = !enLigne ? "perdu" : latenceMs !== null && latenceMs > 1000 ? "degrade" : "nominal";

  return (
    <div className="cockpit-telemetrie" aria-hidden="true">
      <span className="cockpit-telemetrie-item cockpit-telemetrie-liaison" data-etat={etatLiaison}>
        <i />
        {etatLiaison === "perdu" ? "Liaison perdue" : etatLiaison === "degrade" ? "Liaison dégradée" : "Liaison nominale"}
      </span>
      <span className="cockpit-telemetrie-sep" />
      <span className="cockpit-telemetrie-item">
        <span className="cockpit-telemetrie-cle">LAT</span>
        <span className="cockpit-telemetrie-val">{latenceMs !== null ? `${latenceMs} ms` : "—"}</span>
      </span>
      <span className="cockpit-telemetrie-sep" />
      <span className="cockpit-telemetrie-item">
        <span className="cockpit-telemetrie-cle">UTC</span>
        <time className="cockpit-telemetrie-val cockpit-telemetrie-horloge">
          {heure ?? "--:--:--"}
        </time>
      </span>
      <span className="cockpit-telemetrie-sep" />
      <span className="cockpit-telemetrie-item">
        <span className="cockpit-telemetrie-cle">AUTO</span>
        <span className="cockpit-telemetrie-val">{autoActif ? `${intervalleAuto} s` : "off"}</span>
      </span>
    </div>
  );
}
