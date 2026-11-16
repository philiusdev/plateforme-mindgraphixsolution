"use client";

import { useEffect, useId, useRef } from "react";
import type { RefObject } from "react";

import styles from "./code-segmente.module.css";

type CodeSegmenteProps = {
  /** Valeur courante, deja filtree par le parent ou non. */
  valeur: string;
  onChange: (valeur: string) => void;
  /** Nombre de cases. Huit pour les codes e-mail et personnels. */
  longueur?: number;
  /** N'accepte que les chiffres. */
  numerique?: boolean;
  /** Masque les caracteres saisis dans les cases. */
  masque?: boolean;
  /** Libelle visible au-dessus des cases. */
  legende?: string;
  /** Style de rendu compact pour le terminal de confirmation. */
  variante?: "standard" | "matrix";
  /**
   * Nom accessible quand il n'y a pas de legende visible. Dans tous les cas,
   * l'ecran lecteur annonce ce libelle, jamais les puces affichees.
   */
  label: string;
  /** Identifiant du texte d'aide, relie au champ par `aria-describedby`. */
  aideId?: string;
  autoComplete?: string;
  autoFocus?: boolean;
  desactive?: boolean;
  /** Appele une seule fois quand la derniere case vient d'etre remplie. */
  onComplete?: (valeur: string) => void;
  /** Reference du champ, pour donner le focus depuis le parent. */
  inputRef?: RefObject<HTMLInputElement | null>;
};

/**
 * Saisie d'un code court en cases separees.
 *
 * Un seul champ porte la valeur : les cases sont un rendu, pas huit champs.
 * Le collage, la suppression, le clavier mobile et les lecteurs d'ecran
 * fonctionnent donc comme sur une saisie ordinaire. Le champ reste accessible
 * au focus, invisible, et c'est le cadre des cases qui montre l'etat actif.
 */
export function CodeSegmente({
  valeur,
  onChange,
  longueur = 8,
  numerique = false,
  masque = false,
  legende,
  variante = "standard",
  label,
  aideId,
  autoComplete = "one-time-code",
  autoFocus = false,
  desactive = false,
  onComplete,
  inputRef,
}: CodeSegmenteProps) {
  const id = useId();
  const champ = useRef<HTMLInputElement>(null);
  const derniereCompletion = useRef<string | null>(null);

  useEffect(() => {
    if (valeur.length < longueur) derniereCompletion.current = null;
  }, [longueur, valeur]);

  const filtrer = (brut: string) => {
    const sansEspaces = numerique ? brut.replace(/\D/g, "") : brut.replace(/[^\x21-\x7e]/g, "");
    return sansEspaces.slice(0, longueur);
  };

  const suivant = (brut: string) => {
    const filtre = filtrer(brut);
    onChange(filtre);
    if (filtre.length < longueur) {
      derniereCompletion.current = null;
      return;
    }
    if (derniereCompletion.current !== filtre) {
      derniereCompletion.current = filtre;
      onComplete?.(filtre);
    }
  };

  const cases = Array.from({ length: longueur }, (_, index) => {
    const caractere = valeur[index];
    const etat = caractere ? "remplie" : index === valeur.length ? "suivante" : "vide";
    return (
      <span key={index} data-etat={etat} aria-hidden="true">
        {caractere ? (masque ? "•" : caractere) : ""}
      </span>
    );
  });

  return (
    <label className={styles.champ} data-desactive={desactive || undefined} data-variante={variante} data-longueur={longueur}>
      {legende ? <span className={styles.legende}>{legende}</span> : null}
      <span className={styles.cases}>{cases}</span>
      <input
        ref={(noeud) => {
          champ.current = noeud;
          if (inputRef) inputRef.current = noeud;
        }}
        id={id}
        className={styles.saisie}
        type="text"
        inputMode={numerique ? "numeric" : "text"}
        autoComplete={autoComplete}
        autoCapitalize="off"
        autoCorrect="off"
        spellCheck={false}
        enterKeyHint="done"
        pattern={numerique ? `[0-9]{${longueur}}` : `[\\x21-\\x7e]{${longueur}}`}
        maxLength={longueur}
        required
        disabled={desactive}
        autoFocus={autoFocus}
        aria-label={label}
        aria-describedby={aideId}
        value={valeur}
        onClick={() => champ.current?.focus()}
        onChange={(evenement) => suivant(evenement.target.value)}
      />
    </label>
  );
}
