"use client";

import type { ReactElement } from "react";

/**
 * Squelette de chargement.
 *
 * Un tableau qui n'existe pas encore fait sauter la mise en page a l'arrivee
 * des donnees, et un texte « Chargement… » n'occupe aucune place : l'ecran
 * sautait deux fois. Le squelette reserve la hauteur reelle — meme nombre de
 * lignes, meme nombre de colonnes que la table qui remplacera — et n'affiche que
 * des formes sans texte, dont l'absence de contenu est annoncee une seule fois,
 * dans une region `role="status"` montee avec le squelette.
 *
 * Aucun mot n'est place dans le tableau lui-meme : un lecteur d'ecran qui
 * lirait « ligne 3, colonne 2 » pendant le chargement croirait a des donnees.
 */
export function Squelette({ lignes = 6, colonnes = 4 }: { lignes?: number; colonnes?: number }): ReactElement {
  // Un squelette de zero ligne ou de zero colonne dessinerait un tableau vide,
  // qui se lit encore comme une liste sans resultat.
  const rangees = Math.max(1, Math.floor(lignes));
  const cellules = Math.max(1, Math.floor(colonnes));

  return (
    <div className="ui-squelette" aria-busy="true">
      <p className="visually-hidden" role="status">
        Chargement en cours.
      </p>
      <div className="table-wrap" aria-hidden="true">
        <table className="ui-squelette-table">
          <tbody>
            {Array.from({ length: rangees }, (_, ligne) => (
              <tr key={ligne}>
                {Array.from({ length: cellules }, (_, colonne) => (
                  <td key={colonne}>
                    <span className="ui-squelette-cellule" />
                  </td>
                ))}
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </div>
  );
}