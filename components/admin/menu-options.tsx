"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { createPortal } from "react-dom";

import styles from "./menu-options.module.css";

type PositionPanneau = {
  haut: number;
  droite: number;
};

type MenuOptionsProps = {
  theme: "dark" | "light";
  densite: "confort" | "compact";
  pleinEcran: boolean;
  sonActif: boolean;
  onPalette: () => void;
  onPleinEcran: () => void;
  onSon: () => void;
  onImprimer: () => void;
  /** Copie l'adresse de la section ouverte : le seul acces au geste sur mobile. */
  onCopierLien: () => void;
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
  onCopierLien,
  onTheme,
  onDensite,
  onAide,
}: MenuOptionsProps) {
  const [ouvert, setOuvert] = useState(false);
  const [position, setPosition] = useState<PositionPanneau | null>(null);
  const zone = useRef<HTMLDivElement>(null);
  const bouton = useRef<HTMLButtonElement>(null);
  const panneau = useRef<HTMLElement>(null);

  const lirePosition = useCallback((): PositionPanneau => {
    const rectangle = bouton.current?.getBoundingClientRect();
    if (!rectangle) return { haut: 56, droite: 12 };
    const panneauRectangle = panneau.current?.getBoundingClientRect();
    const marge = 12;
    const hauteurPanneau = panneauRectangle?.height ?? Math.min(320, window.innerHeight - marge * 2);
    const largeurPanneau = panneauRectangle?.width ?? Math.min(272, window.innerWidth - marge * 2);

    return {
      haut: Math.min(rectangle.bottom + 8, Math.max(marge, window.innerHeight - hauteurPanneau - marge)),
      droite: Math.min(
        Math.max(marge, window.innerWidth - rectangle.right),
        Math.max(marge, window.innerWidth - largeurPanneau - marge),
      ),
    };
  }, []);

  useEffect(() => {
    if (!ouvert) return;
    const premiereAction = panneau.current?.querySelector<HTMLButtonElement>("button");
    (premiereAction ?? panneau.current)?.focus();

    function surClic(evenement: MouseEvent) {
      const cible = evenement.target;
      if (
        cible instanceof Node &&
        !zone.current?.contains(cible) &&
        !panneau.current?.contains(cible)
      ) {
        setOuvert(false);
      }
    }
    function surTouche(evenement: KeyboardEvent) {
      if (evenement.key === "Escape") {
        setOuvert(false);
        bouton.current?.focus();
      }
    }
    function repositionner() {
      setPosition(lirePosition());
    }
    repositionner();
    document.addEventListener("mousedown", surClic);
    document.addEventListener("keydown", surTouche);
    window.addEventListener("resize", repositionner);
    window.addEventListener("scroll", repositionner, true);
    return () => {
      document.removeEventListener("mousedown", surClic);
      document.removeEventListener("keydown", surTouche);
      window.removeEventListener("resize", repositionner);
      window.removeEventListener("scroll", repositionner, true);
    };
  }, [lirePosition, ouvert]);

  function agir(action: () => void) {
    setOuvert(false);
    bouton.current?.focus();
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
        aria-controls="options-console"
        aria-expanded={ouvert}
        onClick={() => {
          if (!ouvert) setPosition(lirePosition());
          setOuvert(!ouvert);
        }}>
        <svg aria-hidden="true" viewBox="0 0 24 24" focusable="false">
          <path d="M4 7h10M18 7h2M4 17h2M10 17h10M14 4v6M8 14v6" />
        </svg>
      </button>

      {ouvert && typeof document !== "undefined"
        ? createPortal(
            <section
              ref={panneau}
              id="options-console"
              className={styles.panneau}
              style={{ top: position?.haut ?? 56, right: position?.droite ?? 12 }}
              role="dialog"
              aria-label="Options de la console"
              tabIndex={-1}>
              <header className={styles.entete}>
                <strong>Options</strong>
                <span>Console</span>
              </header>

              <div className={styles.groupe} role="group" aria-label="Affichage">
                <p className={styles.libelle}>Affichage</p>
                <button
                  type="button"
                  className={styles.action}
                  aria-pressed={theme === "dark"}
                  title="Basculer le thème de la console"
                  onClick={() => agir(onTheme)}
                >
                  <span className={styles.libelleAction}>
                    <span>Thème</span>
                    <small>Appareil</small>
                  </span>
                  <span className={`${styles.valeur} ${theme === "dark" ? styles.actif : ""}`}>
                    {theme === "dark" ? "Sombre" : "Clair"}
                  </span>
                </button>
                <button
                  type="button"
                  className={styles.action}
                  aria-pressed={densite === "compact"}
                  title="Basculer la densité de l’interface"
                  onClick={() => agir(onDensite)}
                >
                  <span className={styles.libelleAction}>
                    <span>Densité</span>
                    <small>Appareil</small>
                  </span>
                  <span className={`${styles.valeur} ${densite === "compact" ? styles.actif : ""}`}>
                    {densite === "confort" ? "Confort" : "Compacte"}
                  </span>
                </button>
                <button
                  type="button"
                  className={styles.action}
                  aria-pressed={pleinEcran}
                  title="Basculer le mode plein écran"
                  onClick={() => agir(onPleinEcran)}
                >
                  <span className={styles.libelleAction}>
                    <span>Plein écran</span>
                    <small>Appareil</small>
                  </span>
                  <span className={`${styles.valeur} ${pleinEcran ? styles.actif : ""}`}>
                    {pleinEcran ? "Actif" : "Inactif"}
                  </span>
                </button>
              </div>

              <div className={styles.groupe} role="group" aria-label="Console">
                <p className={styles.libelle}>Console</p>
                <button type="button" className={styles.action} onClick={() => agir(onPalette)}>
                  <span className={styles.libelleAction}>
                    <span>Palette de commandes</span>
                    <small>Navigation</small>
                  </span>
                  <kbd>Ctrl/Cmd+Maj+K</kbd>
                </button>
                <button
                  type="button"
                  className={styles.action}
                  aria-pressed={sonActif}
                  title="Basculer le son des alertes"
                  onClick={() => agir(onSon)}
                >
                  <span className={styles.libelleAction}>
                    <span>Son des alertes</span>
                    <small>Appareil</small>
                  </span>
                  <span className={`${styles.valeur} ${sonActif ? styles.actif : ""}`}>
                    {sonActif ? "Activé" : "Coupé"}
                  </span>
                </button>
                <button
                  type="button"
                  className={styles.action}
                  aria-label="Copier le lien de cette section"
                  onClick={() => agir(onCopierLien)}
                >
                  <span className={styles.libelleAction}>
                    <span>Copier le lien</span>
                    <small>Section</small>
                  </span>
                </button>
                <button type="button" className={styles.action} onClick={() => agir(onImprimer)}>
                  <span className={styles.libelleAction}>
                    <span>Imprimer</span>
                    <small>Document</small>
                  </span>
                  <kbd>⌘P</kbd>
                </button>
                <button type="button" className={styles.action} onClick={() => agir(onAide)}>
                  <span className={styles.libelleAction}>
                    <span>Raccourcis clavier</span>
                    <small>Aide</small>
                  </span>
                  <kbd>?</kbd>
                </button>
              </div>
            </section>,
            document.body,
          )
        : null}
    </div>
  );
}
