"use client";

import type { ReactElement, ReactNode } from "react";

import type { ModeAffichage } from "./mode-affichage";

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
 * La legende nomme le tableau et son contenu. La region `role="status"` annonce
 * seulement le nombre de lignes, afin que le changement de liste soit annonce
 * sans repeter le resume entier.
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

type OptionsCarteMobile<Ligne> = {
  titre: (ligne: Ligne) => ReactNode;
  colonnes?: string[];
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
  carteMobile,
  cartesToujours = false,
  modeAffichage,
  children,
}: {
  colonnes: ColonneTableau<Ligne>[];
  lignes: Ligne[];
  /** cle stable par ligne ; utilisee comme cle React */
  cleLigne: (ligne: Ligne) => string;
  /** resume accessible, annonce quand la liste change */
  resume?: string;
  /** rendu mobile en cartes, lorsque les cellules tabulaires sont trop denses */
  carteMobile?: OptionsCarteMobile<Ligne>;
  /** cartes sobres a toutes les largeurs : le tableau reste dans le DOM
   *  (memes rendus, memes handlers) mais n'est jamais montre ; c'est la
   *  liste de cartes du meme patron qui s'affiche, desktop compris. */
  cartesToujours?: boolean;
  modeAffichage?: ModeAffichage;
  children?: ReactNode; // rendu quand lignes.length === 0
}): ReactElement {
  const compte = `${lignes.length} ligne${lignes.length === 1 ? "" : "s"} affichée${lignes.length === 1 ? "" : "s"}.`;
  const classesPresentation =
    modeAffichage === undefined
      ? `${carteMobile ? " ui-tableau--cartes" : ""}${cartesToujours ? " ui-tableau--cartes-toujours" : ""}`
      : modeAffichage === "grille"
        ? " ui-tableau--cartes-toujours"
        : carteMobile
          ? " ui-tableau--cartes"
          : "";
  const afficherTableau = modeAffichage === undefined || modeAffichage === "liste";

  return (
    <div className={`ui-tableau${classesPresentation}`}>
      {/* Toujours montee, meme a vide : c'est ce qui permet d'annoncer la
          nouvelle longueur de la liste apres un filtre ou un changement de page. */}
      <p className="visually-hidden" role="status">
        {compte}
      </p>

      {lignes.length === 0 ? (
        <div className="ui-tableau-vide">{children}</div>
      ) : (
        <>
          {afficherTableau ? (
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
          ) : null}
          {carteMobile ? (
            <div className="ui-card-list" aria-label={resume}>
              {lignes.map((ligne) => (
                <article className="ui-data-card" key={cleLigne(ligne)}>
                  <h3>{carteMobile.titre(ligne)}</h3>
                  {colonnes
                    .filter((colonne) => !carteMobile.colonnes || carteMobile.colonnes.includes(colonne.cle))
                    .map((colonne) => (
                      <div className="ui-data-field" key={colonne.cle} data-cle={colonne.cle}>
                        <span>{colonne.titre}</span>
                        <div>{colonne.rendu(ligne)}</div>
                      </div>
                    ))}
                </article>
              ))}
            </div>
          ) : null}
        </>
      )}
    </div>
  );
}