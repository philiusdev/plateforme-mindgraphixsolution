"use client";

import { useEffect, useRef, useState } from "react";

import styles from "./menu-options.module.css";

type MenuOptionsProps = {
  theme: "dark" | "light";
  densite: "confort" | "compact";
  pleinEcran: boolean;
  sonActif: boolean;
  onPalette: () => void;
  onPleinEcran: () => void;
  onSon: () => void;
  onImprimer: () => void;
  onTheme: () => void;
  onDensite: () => void;
  onAide: () => void;
};

export function MenuOptions({
  theme,
  densite,
  pleinEcran,
  sonActif,
  onPalette,
  onPleinEcran,
  onSon,
  onImprimer,
  onTheme,
  onDensite,
  onAide,
}: MenuOptionsProps) {
  const [ouvert, setOuvert] = useState(false);
  const zone = useRef<HTMLDivElement>(null);
  const bouton = useRef<HTMLButtonElement>(null);

  useEffect(() => {
    if (!ouvert) return;
    function surClic(evenement: MouseEvent) {
      if (zone.current && !zone.current.contains(evenement.target as Node)) setOuvert(false);
    }
    function surTouche(evenement: KeyboardEvent) {
      if (evenement.key === "Escape") {
        setOuvert(false);
        bouton.current?.focus();
      }
    }
    document.addEventListener("mousedown", surClic);
    document.addEventListener("keydown", surTouche);
    return () => {
      document.removeEventListener("mousedown", surClic);
      document.removeEventListener("keydown", surTouche);
    };
  }, [ouvert]);

  function agir(action: () => void) {
    setOuvert(false);
    action();
  }

  return (
    <div className={styles.zone} ref={zone}>
      <button
        ref={bouton}
        className={styles.bouton}
        type="button"
        aria-label="Options de la console"
        aria-haspopup="dialog"
        aria-expanded={ouvert}
        onClick={() => setOuvert((valeur) => !valeur)}>
        <svg aria-hidden="true" viewBox="0 0 24 24" focusable="false">
          <path d="M4 7h10M18 7h2M4 17h2M10 17h10M14 4v6M8 14v6" />
        </svg>
      </button>

      {ouvert ? (
        <section className={styles.panneau} role="dialog" aria-label="Options de la console">
          <header className={styles.entete}>
            <strong>Options</strong>
            <span>Console</span>
          </header>

          <div className={styles.groupe} role="group" aria-label="Affichage">
            <p className={styles.libelle}>Affichage</p>
            <button type="button" className={styles.action} onClick={() => agir(onTheme)}>
              <span>Thème</span>
              <span className={styles.valeur}>{theme === "dark" ? "Sombre" : "Clair"}</span>
            </button>
            <button type="button" className={styles.action} onClick={() => agir(onDensite)}>
              <span>Densité</span>
              <span className={styles.valeur}>{densite === "confort" ? "Confort" : "Compacte"}</span>
            </button>
            <button type="button" className={styles.action} onClick={() => agir(onPleinEcran)}>
              <span>Plein écran</span>
              <kbd>F</kbd>
            </button>
          </div>

          <div className={styles.groupe} role="group" aria-label="Console">
            <p className={styles.libelle}>Console</p>
            <button type="button" className={styles.action} onClick={() => agir(onPalette)}>
              <span>Palette de commandes</span>
              <kbd>⌘⇧K</kbd>
            </button>
            <button type="button" className={styles.action} onClick={() => agir(onSon)}>
              <span>Son des alertes</span>
              <span className={styles.valeur}>{sonActif ? "Activé" : "Coupé"}</span>
            </button>
            <button type="button" className={styles.action} onClick={() => agir(onImprimer)}>
              <span>Imprimer</span>
              <kbd>⌘P</kbd>
            </button>
            <button type="button" className={styles.action} onClick={() => agir(onAide)}>
              <span>Raccourcis clavier</span>
              <kbd>?</kbd>
            </button>
          </div>
        </section>
      ) : null}
    </div>
  );
}
