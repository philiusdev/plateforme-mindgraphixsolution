"use client";

import { useEffect, useId, useRef, type ReactElement, type ReactNode } from "react";
import { createPortal } from "react-dom";

const FOCUSABLE = 'button:not([disabled]), a[href], input:not([disabled]), select:not([disabled]), textarea:not([disabled]), [tabindex]:not([tabindex="-1"])';

export function Drawer({
  open,
  title,
  description,
  onClose,
  closeDisabled = false,
  children,
  size = "default",
  presentation = "bord",
}: {
  open: boolean;
  title: string;
  description?: string;
  onClose: () => void;
  closeDisabled?: boolean;
  children: ReactNode;
  size?: "default" | "wide" | "full";
  /** Bord : tiroir collé au bord (défaut, historique). Centre : grande surface centrée. */
  presentation?: "bord" | "centre";
}): ReactElement | null {
  const id = useId();
  const panel = useRef<HTMLElement>(null);
  const onCloseRef = useRef(onClose);

  useEffect(() => {
    onCloseRef.current = () => {
      if (!closeDisabled) onClose();
    };
  }, [closeDisabled, onClose]);

  useEffect(() => {
    if (!open) return;
    const previousFocus = document.activeElement instanceof HTMLElement ? document.activeElement : null;
    const previousOverflow = document.body.style.overflow;
    document.body.style.overflow = "hidden";
    panel.current?.focus();

    function auDessus(): boolean {
      const current = panel.current;
      if (!current) return false;
      if (current.querySelector('[aria-modal="true"]')) return false;
      const rect = current.getBoundingClientRect();
      for (const couche of document.elementsFromPoint(rect.left + rect.width / 2, rect.top + rect.height / 2)) {
        const modale = couche.closest('[aria-modal="true"]');
        if (modale) return modale === current;
      }
      return false;
    }

    function handleKeyDown(event: KeyboardEvent) {
      if (!auDessus()) return;
      if (event.key === "Escape") {
        event.preventDefault();
        onCloseRef.current();
        return;
      }
      if (event.key !== "Tab" || !panel.current) return;
      const focusable = Array.from(panel.current.querySelectorAll<HTMLElement>(FOCUSABLE));
      const first = focusable[0];
      const last = focusable[focusable.length - 1];
      if (!first || !last) {
        event.preventDefault();
        panel.current.focus();
      } else if (event.shiftKey && (document.activeElement === first || document.activeElement === panel.current)) {
        event.preventDefault();
        last.focus();
      } else if (!event.shiftKey && document.activeElement === last) {
        event.preventDefault();
        first.focus();
      } else if (document.activeElement && !panel.current.contains(document.activeElement)) {
        event.preventDefault();
        first.focus();
      }
    }

    document.addEventListener("keydown", handleKeyDown);
    return () => {
      document.removeEventListener("keydown", handleKeyDown);
      document.body.style.overflow = previousOverflow;
      if (previousFocus?.isConnected) previousFocus.focus();
    };
  }, [open]);

  if (!open || typeof document === "undefined") return null;

  return createPortal(
    <div
      className="ui-drawer-overlay"
      data-presentation={presentation}
      onMouseDown={(event) => {
        if (!closeDisabled && event.target === event.currentTarget) onClose();
      }}>
      <section
        ref={panel}
        className="ui-drawer"
        data-size={size}
        data-presentation={presentation}
        role="dialog"
        aria-modal="true"
        aria-labelledby={`${id}-title`}
        aria-describedby={description ? `${id}-description` : undefined}
        tabIndex={-1}>
        <header className="ui-drawer-header">
          <div>
            <h2 id={`${id}-title`}>{title}</h2>
            {description ? <p id={`${id}-description`}>{description}</p> : null}
          </div>
          <button className="ui-bouton-fantome" type="button" onClick={onClose} disabled={closeDisabled} aria-label="Fermer le panneau">
            Fermer
          </button>
        </header>
        <div className="ui-drawer-content">{children}</div>
      </section>
    </div>,
    document.body,
  );
}
