"use client";

import type { ReactElement } from "react";

import { Bouton } from "./bouton";
import styles from "./mode-affichage.module.css";

export type ModeAffichage = "liste" | "grille";

type Props = {
  value: ModeAffichage;
  onChange: (mode: ModeAffichage) => void;
};

export function SelecteurModeAffichage({ value, onChange }: Props): ReactElement {
  return (
    <div className={styles.selecteur} role="group" aria-label="Mode d’affichage">
      <Bouton
        type="button"
        variante="secondary"
        className={styles.option}
        aria-pressed={value === "liste"}
        onClick={() => onChange("liste")}
      >
        Liste
      </Bouton>
      <Bouton
        type="button"
        variante="secondary"
        className={styles.option}
        aria-pressed={value === "grille"}
        onClick={() => onChange("grille")}
      >
        Grille
      </Bouton>
    </div>
  );
}
