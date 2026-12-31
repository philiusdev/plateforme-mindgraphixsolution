"use client";

import type { ReactElement, ReactNode } from "react";
import { useEffect, useRef, useCallback } from "react";

import "./tokens.css";
import "./drawer.css";
import { Bouton } from "./bouton";

export type DrawerCote = "right" | "left" | "bottom";

interface DrawerProps {
  /** Ouvert/fermé */
  ouvert: boolean;
  /** Callback de fermeture */
  onFermer: () => void;
  /** Titre du tiroir */
  titre: string;
  /** Description (accessibilité) */
  description?: string;
  /** Contenu principal */
  children: ReactNode;
  /** Actions dans le pied */
  actions?: ReactNode;
  /** Côté d'apparition */
  cote?: DrawerCote;
  /** Largeur (desktop) / Hauteur (bottom) */
  taille?: number | string;
  /** Fermer au clic sur le fond */
  fermerSurFond?: boolean;
  /** Fermer à la touche Échap */
  fermerSurEchap?: boolean;
  /** Classe CSS additionnelle */
  className?: string;
  /** ID pour aria-labelledby */
  id?: string;
}

/**
 * Tiroir (Drawer) — panneau latéral ou basal.
 *
 * Desktop : slide depuis la droite (ou gauche)
 * Mobile : slide depuis le bas (bottom sheet)
 * Accessible : focus trap, Échap, backdrop
 */
export function Drawer({
  ouvert,
  onFermer,
  titre,
  description,
  children,
  actions,
  cote = "right",
  taille,
  fermerSurFond = true,
  fermerSurEchap = true,
  className,
  id,
}: DrawerProps): ReactElement | null {
  const drawerRef = useRef<HTMLDivElement>(null);
  const dernierFocusRef = useRef<HTMLElement | null>(null);
  const titreId = `${id ?? "drawer"}-titre`;
  const descriptionId = description ? `${id ?? "drawer"}-description` : undefined;
  const estMobile = typeof window !== "undefined" && window.innerWidth <= 760;
  const coteEffectif = estMobile ? "bottom" : cote;

  const gererTab = useCallback((event: KeyboardEvent) => {
    if (!ouvert || event.key !== "Tab") return;
    const drawer = drawerRef.current;
    if (!drawer) return;

    const elementsFocusables = drawer.querySelectorAll<HTMLElement>(
      'button, [href], input, select, textarea, [tabindex]:not([tabindex="-1"])'
    );
    const premier = elementsFocusables[0];
    const dernier = elementsFocusables[elementsFocusables.length - 1];

    if (event.shiftKey && document.activeElement === premier) {
      event.preventDefault();
      dernier?.focus();
    } else if (!event.shiftKey && document.activeElement === dernier) {
      event.preventDefault();
      premier?.focus();
    }
  }, [ouvert]);

  useEffect(() => {
    if (ouvert) {
      dernierFocusRef.current = document.activeElement as HTMLElement;
      document.addEventListener("keydown", gererTab);
      document.body.style.overflow = "hidden";
    }
    return () => {
      document.removeEventListener("keydown", gererTab);
      document.body.style.overflow = "";
    };
  }, [ouvert, gererTab]);

  const gererClicFond = (event: React.MouseEvent<HTMLDivElement>) => {
    if (!fermerSurFond) return;
    if (event.target === event.currentTarget) onFermer();
  };

  const gererTouche = (event: React.KeyboardEvent<HTMLDivElement>) => {
    if (fermerSurEchap && event.key === "Escape") {
      event.preventDefault();
      onFermer();
    }
  };

  if (!ouvert) return null;

  const classes = [
    "ui-drawer",
    `ui-drawer--${coteEffectif}`,
    className,
  ].filter(Boolean).join(" ");

  const style: React.CSSProperties = {};
  if (taille) {
    if (coteEffectif === "bottom") {
      style.height = typeof taille === "number" ? `${taille}px` : taille;
    } else {
      style.width = typeof taille === "number" ? `${taille}px` : taille;
    }
  }

  return (
    <div
      className="ui-drawer-backdrop"
      onClick={gererClicFond}
      onKeyDown={gererTouche}
      role="dialog"
      aria-modal="true"
      aria-labelledby={titreId}
      aria-describedby={descriptionId}
    >
      <aside
        ref={drawerRef}
        id={id}
        className={classes}
        style={style}
        onClick={(e) => e.stopPropagation()}
      >
        <header className="ui-drawer-entete">
          <div className="ui-drawer-titre-bloc">
            <h2 id={titreId} className="ui-drawer-titre">{titre}</h2>
            {description && <p id={descriptionId} className="ui-drawer-description">{description}</p>}
          </div>
          <button
            type="button"
            className="ui-drawer-fermer"
            onClick={onFermer}
            aria-label="Fermer le tiroir"
          >
            <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
              {coteEffectif === "bottom" ? (
                <path d="M18 15 12 9 6 15" />
              ) : coteEffectif === "left" ? (
                <path d="M15 18l-6-6 6-6" />
              ) : (
                <path d="M9 18l6-6-6-6" />
              )}
            </svg>
          </button>
        </header>
        <div className="ui-drawer-corps">
          {children}
        </div>
        {actions ? (
          <footer className="ui-drawer-pied">
            <div className="ui-drawer-actions">{actions}</div>
          </footer>
        ) : null}
      </aside>
    </div>
  );
}