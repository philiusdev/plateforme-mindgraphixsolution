"use client";

import { useEffect, useId, useRef, useState } from "react";
import type { ReactElement } from "react";

/**
 * Champ de recherche a saisie differee.
 *
 * Les listes de la console interrogeaient la base a chaque lettre : dix requetes
 * pour un nom de boutique, dont neuf annulees par la dixieme sans avoir evite la
 * charge. Ici le champ reste pilote par la saisie — l'administrateur voit ce
 * qu'il tape — mais `onChange` n'est appele qu'apres `delaiMs` sans mouvement.
 *
 * Trois details font la difference entre un champ et une source de bogues :
 *
 *   - la frappe en attente est ANNULEE des que la valeur remonte d'ailleurs
 *     (filtre change, effacement du parent) ; on ne renvoie pas une saisie que
 *     l'ecran vient d'abandonner ;
 *   - le rappel `onChange` est garde dans une reference, parce qu'un parent qui
 *     passe une fleche en ligne re-creerait le minuteur a chaque rendu et la
 *     frappe ne partirait jamais ;
 *   - l'effacement est immediat : un filtre doit repartir des que l'on renonce
 *     a filtrer, sans attendre les trois cent millisecondes du delai.
 *
 * Le label est masque visuellement mais toujours present : un `placeholder`
 * disparait a la premiere frappe, et l-ecran perd alors le nom du champ.
 */
export function ChampRecherche({
  valeur,
  onChange,
  placeholder,
  delaiMs = 300,
  libelle,
  onClear,
  autoFocus,
  id: idProp,
  ariaInvalid,
  ariaDescribedby,
}: {
  valeur: string;
  onChange: (valeur: string) => void;
  placeholder?: string;
  delaiMs?: number; // defaut 300
  libelle: string; // label cache, obligatoire
  onClear?: () => void;
  autoFocus?: boolean;
  /** Identifiant impose par l'appelant (ex. libelle parent) ; genere sinon. */
  id?: string;
  ariaInvalid?: boolean;
  ariaDescribedby?: string;
}): ReactElement {
  const idGenere = useId();
  const id = idProp ?? idGenere;
  const [saisie, setSaisie] = useState(valeur);
  const [valeurVue, setValeurVue] = useState(valeur);

  const refOnChange = useRef(onChange);
  const refOnClear = useRef(onClear);
  const refInput = useRef<HTMLInputElement>(null);
  // Derniere valeur que l'ecran a reellement recue, et sur laquelle il peut
  // donc repartir. Ecrit uniquement dans un effet ou dans un gestionnaire, jamais
  // pendant le rendu.
  const dernierReconnu = useRef(valeur);

  useEffect(() => {
    refOnChange.current = onChange;
    refOnClear.current = onClear;
  });

  // La valeur peut changer ailleurs que dans ce champ (filtre, effacement chez
  // le parent) : le suivi reste alors sur l'ecran, sinon il afficherait une
  // frappe qui n'existe plus. L'ajustement se fait pendant le rendu et non dans
  // un effet : un effet laisserait passer un rendu de plus avec l'ancienne
  // saisie affichee.
  if (valeur !== valeurVue) {
    setValeurVue(valeur);
    setSaisie(valeur);
  }

  // Ce que l'ecran sait deja n'a pas a lui etre renvoye : sans cela, une
  // valeur qu'il vient d'imposer declencherait une seconde recherche identique.
  useEffect(() => {
    dernierReconnu.current = valeurVue;
  }, [valeurVue]);

  useEffect(() => {
    if (saisie === dernierReconnu.current) return;
    const minuteur = setTimeout(() => {
      dernierReconnu.current = saisie;
      refOnChange.current(saisie);
    }, delaiMs);
    // Toute frappe nouvelle annule la precedente : c'est ce qui fait le delai.
    return () => clearTimeout(minuteur);
  }, [saisie, valeurVue, delaiMs]);

  function effacer() {
    setSaisie("");
    dernierReconnu.current = "";
    refOnChange.current("");
    refOnClear.current?.();
    refInput.current?.focus();
  }

  return (
    <div className="ui-recherche">
      <label htmlFor={id} className="visually-hidden">
        {libelle}
      </label>
      <input
        id={id}
        ref={refInput}
        type="search"
        value={saisie}
        placeholder={placeholder}
        autoFocus={autoFocus}
        autoComplete="off"
        aria-invalid={ariaInvalid || undefined}
        aria-describedby={ariaDescribedby}
        onChange={(event) => setSaisie(event.target.value)}
      />
      {/* Le bouton n'existe que s'il peut faire quelque chose : un bouton
          « effacer » dans un champ vide est un ecran affiche un etat qu'il
          n'a pas. */}
      {saisie.length > 0 ? (
        <button type="button" className="ui-recherche-effacer" onClick={effacer} aria-label="Effacer la recherche">
          <span aria-hidden="true">×</span>
        </button>
      ) : null}
    </div>
  );
}
