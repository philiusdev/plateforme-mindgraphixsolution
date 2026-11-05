"use client";

import Image from "next/image";
import type { ReactElement } from "react";

/**
 * Etat d'attente inline, a la marque.
 *
 * Le petit anneau neutre a ete remplace par le meme medaillon que le
 * chargement de la console : une seule animation d'attente dans le produit.
 */
export function Spinner({
  taille = 16,
  libelle = "Chargement",
}: {
  taille?: number;
  libelle?: string;
}): ReactElement {
  return (
    <span
      className="ui-chargement ui-chargement--mini"
      role="status"
      aria-label={libelle}
      style={{ minHeight: taille }}>
      <span className="ui-chargement-marque" aria-hidden="true" style={{ width: taille, height: taille }}>
        <span className="ui-chargement-orbite ui-chargement-orbite--externe">
          <span />
        </span>
        <span
          className="ui-chargement-medaillon"
          style={{ width: Math.round(taille * 0.8), height: Math.round(taille * 0.8) }}>
          <Image
            src="/images/logo-mark.png"
            alt=""
            width={368}
            height={400}
            className="ui-chargement-logo"
            style={{ width: Math.round(taille * 0.5) }}
          />
        </span>
      </span>
    </span>
  );
}
