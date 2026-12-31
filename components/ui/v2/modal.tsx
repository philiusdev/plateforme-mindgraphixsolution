"use client";

import type { ReactElement, ReactNode } from "react";
import { useEffect, useRef, useCallback } from "react";

import "./tokens.css";
import "./modal.css";
import { Bouton } from "./bouton";

interface ModalProps {
  /** Ouvert/fermé */
  ouvert: boolean;
  /** Callback de fermeture */
  onFermer: () => void;
  /** Titre de la modale */
  titre: string;
  /** Description (accessibilité) */
  description?: string;
  /** Contenu principal */
  children: ReactNode;
  /** Actions dans le pied */
  actions?: ReactNode;
  /** Taille */
  taille?: "small" | "default" | "large" | "full";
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
 * Modale (Dialog) accessible — focus trap, Échap pour fermer, backdrop.
 *
 * Utilise l'élément natif <dialog> avec polyfill comportemental.
 * Taille : small (400px), default (480px), large (760px), full (90vw)
 */
export function Modal({
  ouvert,
  onFermer,
  titre,
  description,
  children,
  actions,
  taille = "default",
  fermerSurFond = true,
  fermerSurEchap = true,
  className,
  id,
}: ModalProps): ReactElement | null {
  const dialogRef = useRef<HTMLDialogElement>(null);
  const dernierFocusRef = useRef<HTMLElement | null>(null);
  const titreId = `${id ?? "modal"}-titre`;
  const descriptionId = description ? `${id ?? "modal"}-description` : undefined;

  // Focus trap
  const gererTab = useCallback((event: KeyboardEvent) => {
    if (!ouvert || event.key !== "Tab") return;
    const dialog = dialogRef.current;
    if (!dialog) return;

    const elementsFocusables = dialog.querySelectorAll<HTMLElement>(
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

  useEffect(() => {
    const dialog = dialogRef.current;
    if (!dialog) return;

    if (ouvert) {
      dialog.showModal();
      // Focus premier élément focusable
      setTimeout(() => {
        const premierFocusable = dialog.querySelector<HTMLElement>(
          'button, [href], input, select, textarea, [tabindex]:not([tabindex="-1"])'
        );
        premierFocusable?.focus();
      }, 0);
    } else {
      dialog.close();
      dernierFocusRef.current?.focus();
    }
  }, [ouvert]);

  const gererClicFond = (event: React.MouseEvent<HTMLDialogElement>) => {
    if (!fermerSurFond) return;
    const rect = dialogRef.current?.getBoundingClientRect();
    if (!rect) return;
    const dansDialog = event.clientX >= rect.left && event.clientX <= rect.right && event.clientY >= rect.top && event.clientY <= rect.bottom;
    if (!dansDialog) onFermer();
  };

  const gererTouche = (event: React.KeyboardEvent<HTMLDialogElement>) => {
    if (fermerSurEchap && event.key === "Escape") {
      event.preventDefault();
      onFermer();
    }
  };

  if (!ouvert) return null;

  const classes = [
    "ui-modal",
    `ui-modal--${taille}`,
    className,
  ].filter(Boolean).join(" ");

  return (
    <dialog
      ref={dialogRef}
      id={id}
      className={classes}
      onClick={gererClicFond}
      onKeyDown={gererTouche}
      role="dialog"
      aria-modal="true"
      aria-labelledby={titreId}
      aria-describedby={descriptionId}
    >
      <div className="ui-modal-contenu">
        <header className="ui-modal-entete">
          <h2 id={titreId} className="ui-modal-titre">{titre}</h2>
          {description && <p id={descriptionId} className="ui-modal-description">{description}</p>}
          <button
            type="button"
            className="ui-modal-fermer"
            onClick={onFermer}
            aria-label="Fermer"
          >
            <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
              <path d="M18 6 6 18M6 6l12 12" />
            </svg>
          </button>
        </header>
        <div className="ui-modal-corps">
          {children}
        </div>
        {actions ? (
          <footer className="ui-modal-pied">
            <div className="ui-modal-actions">{actions}</div>
          </footer>
        ) : null}
      </div>
      <form method="dialog" className="ui-modal-backdrop" aria-hidden="true" />
    </dialog>
  );
}

/** Modale de confirmation (danger) */
export function ModalConfirmation({
  ouvert,
  onFermer,
  onConfirmer,
  titre,
  message,
  texteConfirmer = "Confirmer",
  texteAnnuler = "Annuler",
  chargement = false,
  variante: _variante = "danger",
}: {
  ouvert: boolean;
  onFermer: () => void;
  onConfirmer: () => void;
  titre: string;
  message: string;
  texteConfirmer?: string;
  texteAnnuler?: string;
  chargement?: boolean;
  variante?: "danger" | "primary";
}): ReactElement | null {
  return (
    <Modal
      ouvert={ouvert}
      onFermer={onFermer}
      titre={titre}
      description={message}
      taille="small"
      actions={
        <>
          <Bouton variante="ghost" onClick={onFermer} desactive={chargement}>
            {texteAnnuler}
          </Bouton>
          <Bouton variante="danger" onClick={onConfirmer} chargement={chargement}>
            {texteConfirmer}
          </Bouton>
        </>
      }
    >
      <p className="ui-modal-confirmation-message">{message}</p>
    </Modal>
  );
}