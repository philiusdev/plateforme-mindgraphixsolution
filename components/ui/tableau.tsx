"use client";

import type { ReactElement, ReactNode } from "react";

/**
 * Tableau de donnees de la console, generique sur sa ligne.
 *
 * Six ecrans d'administration assemblaient a la main la meme chose : une liste de
 * colonnes, un en-tete, des lignes, un resume annonce, et le meme vide quand le
 * filtre ne rend rien. Ce composant est cette liste-la, une seule fois. Il ne
 * connait ni la table Supabase, ni le filtre, ni le tri : il recoit des colonnes
 * deja decrites et appelle `onTri`, ce qui laisse chaque ecran maitriser sa
 * requete.
 *
 * La description de colonne porte l'etat de tri (`aria-sort`) sur le `th`, et
 * l'action lui-meme sur un `button` place DANS le `th` : c'est la seule facon
 * d'obtenir a la fois « la colonne est triee » et « cette colonne se trie ».
 * `scope="col"` relie chaque cellule a son en-tete quand le tableau n'a pas
 * d'en-tete de ligne.
 *
 * Le resume est annonce deux fois, et c'est volontaire : une fois comme nom
 * accessible du tableau (legende), une fois dans une region `role="status"`
 * montee des le premier rendu. Une region montee apres coup ne dit rien a un
 * lecteur d'ecran ; il faut qu'elle soit deja la quand la liste change.
 */

/** Les quatre tons de la palette MGS, plus le neutre des pastilles. */
export type Ton = "neutre" | "vert" | "orange" | "rouge" | "bleu";

export type ColonneTableau<Ligne> = {
  cle: string;
  titre: string;
  rendu: (ligne: Ligne) => ReactNode;
  /** rend l'en-tete cliquable et appelle onTri au clic */
  triable?: boolean;
  triActif?: boolean;
  sensTri?: "asc" | "desc";
  onTri?: () => void;
  aligne?: "gauche" | "droite" | "centre";
};

/** `aligne` ne touche que la mise en page : la couleur reste aux tons MGS. */
const ALIGNEMENT: Record<NonNullable<ColonneTableau<unknown>["aligne"]>, string> = {
  gauche: "ui-gauche",
  droite: "ui-droite",
  centre: "ui-centre",
};

export function TableauDonnees<Ligne>({
  colonnes,
  lignes,
  cleLigne,
  resume,
  children,
}: {
  colonnes: ColonneTableau<Ligne>[];
  lignes: Ligne[];
  /** cle stable par ligne ; utilisee comme cle React */
  cleLigne: (ligne: Ligne) => string;
  /** resume accessible, annonce quand la liste change */
  resume?: string;
  children?: ReactNode; // rendu quand lignes.length === 0
}): ReactElement {
  const compte = resume
    ? `${lignes.length} ${resume}.`
    : `${lignes.length} ligne${lignes.length > 1 ? "s" : ""}.`;

  return (
    <div className="ui-tableau">
      {/* Toujours montee, meme a vide : c'est ce qui permet d'annoncer la
          nouvelle longueur de la liste apres un filtre ou un changement de page. */}
      <p className="visually-hidden" role="status">
        {compte}
      </p>

      {lignes.length === 0 ? (
        <div className="ui-tableau-vide">{children}</div>
      ) : (
        <div className="table-wrap">
          <table>
            {resume ? <caption className="visually-hidden">{resume}</caption> : null}
            <thead>
              <tr>
                {colonnes.map((colonne) => {
                  const aligne = colonne.aligne ? ALIGNEMENT[colonne.aligne] : undefined;
                  const tri = colonne.triable
                    ? colonne.triActif
                      ? colonne.sensTri === "desc"
                        ? "descending"
                        : "ascending"
                      : "none"
                    : undefined;
                  return (
                    <th key={colonne.cle} scope="col" className={aligne} aria-sort={tri}>
                      {colonne.triable ? (
                        <button
                          type="button"
                          className="ui-th-tri"
                          onClick={colonne.onTri}
                          title={`Trier par ${colonne.titre.toLowerCase()}`}>
                          {colonne.titre}
                          {/* L'etat est porte par `aria-sort` : la fleche n'est
                              qu'un rappel visuel, elle est donc muette. */}
                          <span className="ui-th-tri-fleche" aria-hidden="true">
                            {colonne.triActif ? (colonne.sensTri === "desc" ? "▼" : "▲") : "↕"}
                          </span>
                        </button>
                      ) : (
                        colonne.titre
                      )}
                    </th>
                  );
                })}
              </tr>
            </thead>
            <tbody>
              {lignes.map((ligne) => (
                <tr key={cleLigne(ligne)}>
                  {colonnes.map((colonne) => (
                    <td key={colonne.cle} className={colonne.aligne ? ALIGNEMENT[colonne.aligne] : undefined}>
                      {colonne.rendu(ligne)}
                    </td>
                  ))}
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </div>
  );
}