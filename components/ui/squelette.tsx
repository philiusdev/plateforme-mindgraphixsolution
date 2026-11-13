"use client";

import type { ReactElement } from "react";

/**
 * Chargement d'une zone qui attend des donnees.
 *
 * La grille reprend le nombre de lignes et de colonnes du contenu attendu,
 * et conserve une annonce accessible sans exposer les cellules decoratives.
 */
export function Squelette({
  lignes = 6,
  colonnes = 4,
  titre = "Chargement en cours",
}: {
  lignes?: number;
  colonnes?: number;
  titre?: string;
}): ReactElement {
  const rangees = Math.min(12, Math.max(1, Number.isFinite(lignes) ? Math.floor(lignes) : 6));
  const colonnesVisibles = Math.min(8, Math.max(1, Number.isFinite(colonnes) ? Math.floor(colonnes) : 4));
  const hauteur = Math.min(640, rangees * 44 + 24);
  const largeurs = [72, 54, 86, 63, 78, 46, 91, 60];

  return (
    <div
      className="ui-squelette"
      aria-busy="true"
      data-lignes={rangees}
      data-colonnes={colonnesVisibles}
      style={{ minHeight: hauteur }}>
      <span className="visually-hidden" role="status" aria-live="polite">
        {titre}
      </span>
      <div className="ui-squelette-grille" aria-hidden="true">
        {Array.from({ length: rangees }, (_, indexLigne) => (
          <div
            className="ui-squelette-ligne"
            key={`ligne-${indexLigne}`}
            style={{ gridTemplateColumns: `repeat(${colonnesVisibles}, minmax(0, 1fr))` }}>
            {Array.from({ length: colonnesVisibles }, (_, indexColonne) => (
              <span
                className="ui-squelette-cellule"
                key={`cellule-${indexLigne}-${indexColonne}`}
                style={{ width: `${largeurs[(indexLigne + indexColonne) % largeurs.length]}%` }}
              />
            ))}
          </div>
        ))}
      </div>
    </div>
  );
}
