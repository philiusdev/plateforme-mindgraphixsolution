"use client";

import { useId, useState } from "react";
import type { FormEvent, ReactElement } from "react";

/**
 * Pagination des listes de la console.
 *
 * Les ecrans qui listent des sites, des demandes ou des espaces avaient chacun
 * « page precedente / page suivante » et un decompte, recopies. Ce composant
 * ajoute ce qui manquait partout : une fenetre glissante qui suit la page
 * courante sur une longue liste, un acces direct (« aller a la page ») des que
 * les numeros ne tiennent plus a l'ecran, et un resume parle.
 *
 * Le resume est une region `role="status"` montee des le premier rendu, jamais
 * conditionnee a la presence de la liste : c'est la seule facon qu'un lecteur
 * d'ecran annonce « page 3 sur 12 » au lieu de deplacer le focus en silence.
 *
 * La pagination ne pilote aucune donnee. Elle appelle `onPage` et `onTaille`,
 * et c'est l'ecran qui recharge sa requete : rien n'est devine ici, parce qu'une
 * liste qui se vide pendant un chargement ferait sauter la pagination.
 */

const TAILLES_PAR_DEFAUT = [10, 20, 50, 100];

/** Un `null` dans la liste des pages a afficher vaut pour une ellipse. */
function pagesVisibles(page: number, pages: number): (number | null)[] {
  if (pages <= 1) return [1];
  const retenues = new Set<number>([1, pages]);
  // Trois pages autour de la page courante : assez pour se reperer sans
  // noyer la rangee de numeros quand la liste fait plusieurs centaines
  // d'entrees.
  for (let candidate = page - 1; candidate <= page + 1; candidate += 1) {
    if (candidate >= 2 && candidate <= pages - 1) retenues.add(candidate);
  }
  const triees = [...retenues].sort((a, b) => a - b);
  const sortie: (number | null)[] = [];
  let precedent = 0;
  for (const p of triees) {
    if (precedent && p - precedent > 1) sortie.push(null);
    sortie.push(p);
    precedent = p;
  }
  return sortie;
}

export function Pagination({
  page,
  pages,
  total,
  taille,
  /** "sites", "demandes" : sert au resume accessible et aux libelles */
  libelle,
  onPage,
  onTaille,
  tailles,
  /** quand le total est une estimation, l'ecran doit le dire */
  totalApproximatif,
}: {
  page: number;
  pages: number;
  total: number;
  taille: number;
  libelle: string;
  onPage: (page: number) => void;
  onTaille?: (taille: number) => void;
  tailles?: number[];
  totalApproximatif?: boolean;
}): ReactElement | null {
  const idAller = useId();
  const idTaille = useId();
  const [saisie, setSaisie] = useState(String(page));
  const [pageVue, setPageVue] = useState(page);

  // `pages` peut tomber a zero le temps qu'un ecran recharge : on travaille
  // alors sur une page unique plutot que de construire une rangee de boutons
  // qui pointent nulle part.
  const pagesEffectives = Math.max(1, pages);
  const pageCourante = Math.min(Math.max(1, page), pagesEffectives);

  // Le champ « aller a la page » suit la page courante : sans cela il
  // continuerait d'afficher le numero tape avant le changement de page. On
  // ajuste pendant le rendu plutot que dans un effet : un effet ici provoquerait
  // un second rendu, donc un rendu ou le champ affiche encore l'ancienne page.
  if (page !== pageVue) {
    setPageVue(page);
    setSaisie(String(pageCourante));
  }

  // Rien a paginer, et rien a changer de taille : on ne rend pas un composant
  // vide, qui laisserait un espace et un `nav` sans contenu utile.
  if (pagesEffectives <= 1 && total <= taille) return null;

  const premier = (pageCourante - 1) * taille + 1;
  const dernier = Math.min(pageCourante * taille, total);
  const decompte =
    total > 0
      ? `${libelle} ${premier} à ${dernier} sur ${totalApproximatif ? "environ " : ""}${total}`
      : "Aucune correspondance";
  const resume = `Page ${pageCourante} sur ${pagesEffectives}. ${decompte}.`;

  // La taille courante doit exister dans la liste, sinon le select afficherait
  // une autre valeur que celle demandee par l'ecran, sans le dire.
  const taillesListe = tailles ?? TAILLES_PAR_DEFAUT;
  const options = taillesListe.includes(taille) ? taillesListe : [taille, ...taillesListe];

  function aller(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const demandee = Number.parseInt(saisie, 10);
    const cible = Number.isNaN(demandee) ? pageCourante : Math.min(Math.max(1, demandee), pagesEffectives);
    if (cible !== pageCourante) onPage(cible);
    setSaisie(String(cible));
  }

  return (
    <nav className="ui-pagination" aria-label={`Pagination des ${libelle}`}>
      <p className="visually-hidden" role="status">
        {resume}
      </p>

      <div className="ui-pagination-liste">
        <button
          type="button"
          className="ui-pagination-btn ui-pagination-btn--fleche"
          onClick={() => onPage(pageCourante - 1)}
          disabled={pageCourante <= 1}
          aria-label="Page précédente">
          <span aria-hidden="true">‹</span>
        </button>

        {pagesVisibles(pageCourante, pagesEffectives).map((p, index) =>
          p === null ? (
            // Les trous n'apportent rien de plus au lecteur d'ecran : le resume
            // annonce deja la position dans la liste.
            <span key={`trou-${index}`} className="ui-pagination-trou" aria-hidden="true">
              …
            </span>
          ) : (
            <button
              key={p}
              type="button"
              className="ui-pagination-btn"
              aria-label={`Page ${p}`}
              aria-current={p === pageCourante ? "page" : undefined}
              onClick={() => onPage(p)}>
              {p}
            </button>
          ),
        )}

        <button
          type="button"
          className="ui-pagination-btn ui-pagination-btn--fleche"
          onClick={() => onPage(pageCourante + 1)}
          disabled={pageCourante >= pagesEffectives}
          aria-label="Page suivante">
          <span aria-hidden="true">›</span>
        </button>
      </div>

      <p className="ui-pagination-total">
        {decompte}
        {totalApproximatif ? " (estimation)" : ""}
      </p>

      {pagesEffectives > 10 ? (
        <form className="ui-pagination-aller" noValidate onSubmit={aller}>
          <label htmlFor={idAller} className="visually-hidden">
            Aller à la page
          </label>
          <input
            id={idAller}
            type="number"
            inputMode="numeric"
            min={1}
            max={pagesEffectives}
            value={saisie}
            onChange={(event) => setSaisie(event.target.value)}
          />
          <button type="submit" className="ui-bouton ui-bouton-fantome">
            Aller
          </button>
        </form>
      ) : null}

      {onTaille ? (
        <div className="ui-pagination-taille">
          <label htmlFor={idTaille} className="visually-hidden">
            Lignes par page
          </label>
          <select
            id={idTaille}
            value={taille}
            onChange={(event) => {
              const demandee = Number.parseInt(event.target.value, 10);
              if (!Number.isNaN(demandee) && demandee !== taille) onTaille(demandee);
            }}>
            {options.map((option) => (
              <option key={option} value={option}>
                {option}
              </option>
            ))}
          </select>
        </div>
      ) : null}
    </nav>
  );
}