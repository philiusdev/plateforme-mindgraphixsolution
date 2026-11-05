"use client";

import type { ReactElement } from "react";

import { ChargementConsole } from "./chargement-console";

/**
 * Chargement d'une zone qui attend des donnees.
 *
 * Le squelette de table a ete remplace par l'animation de la marque : la
 * console n'a qu'un seul langage d'attente, et il porte son logo. La hauteur
 * reelle est toujours reservee — meme nombre de lignes que la table a venir —
 * pour que la page ne saute pas a l'arrivee des donnees.
 *
 * Aucun mot n'est place dans la zone elle-meme en dehors du loader, qui
 * annonce l'attente une seule fois dans une region `role="status"`.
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
  // Un squelette de zero ligne ou de zero colonne dessinerait un tableau vide,
  // qui se lit encore comme une liste sans resultat.
  const rangees = Math.max(1, Math.floor(lignes));
  const cellules = Math.max(1, Math.floor(colonnes));
  // Meme hauteur approximative que la table remplacee, bornee pour les tres
  // grands tableaux qui ne doivent pas repousser le reste de l'ecran.
  const hauteur = Math.min(640, Math.max(86, rangees * 46 + 20));

  return (
    <div
      className={`ui-squelette${rangees === 1 ? " ui-squelette--courte" : ""}`}
      aria-busy="true"
      data-lignes={rangees}
      data-colonnes={cellules}
      style={{ minHeight: rangees === 1 ? 40 : hauteur }}>
      <ChargementConsole
        variante={rangees === 1 ? "mini" : "ligne"}
        titre={titre}
        description={rangees === 1 ? undefined : "Préparation des données de cet écran…"}
      />
    </div>
  );
}
