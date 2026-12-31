"use client";

import type { ReactElement, ReactNode, Dispatch, SetStateAction } from "react";
import { createContext, useContext, useState, useCallback, useEffect, useId } from "react";

import "./tokens.css";
import "./toast.css";
import { Bouton } from "./bouton";

export type ToastTon = "neutre" | "vert" | "orange" | "rouge" | "bleu";

export interface Toast {
  id: string;
  ton: ToastTon;
  titre?: string;
  message: string;
  action?: { label: string; onClick: () => void };
  duree?: number; // ms, 0 = persistant
  date: number;
}

interface ToastContextValue {
  toasts: Toast[];
  ajouter: (toast: Omit<Toast, "id" | "date">) => string;
  supprimer: (id: string) => void;
  vider: () => void;
}

const ToastContext = createContext<ToastContextValue | null>(null);

/**
 * Fournisseur de toasts — à placer à la racine de l'application.
 */
export function ToastProvider({ children }: { children: ReactNode }): ReactElement {
  const [toasts, setToasts] = useState<Toast[]>([]);

  const ajouter = useCallback((toast: Omit<Toast, "id" | "date">) => {
    const id = `toast-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`;
    const nouveauToast: Toast = { ...toast, id, date: Date.now() };
    setToasts((prev) => [...prev, nouveauToast]);
    return id;
  }, []);

  const supprimer = useCallback((id: string) => {
    setToasts((prev) => prev.filter((t) => t.id !== id));
  }, []);

  const vider = useCallback(() => {
    setToasts([]);
  }, []);

  return (
    <ToastContext.Provider value={{ toasts, ajouter, supprimer, vider }}>
      {children}
      <ToastContainer toasts={toasts} onSupprimer={supprimer} />
    </ToastContext.Provider>
  );
}

/**
 * Hook pour utiliser les toasts dans un composant.
 */
export function useToast(): ToastContextValue {
  const context = useContext(ToastContext);
  if (!context) {
    throw new Error("useToast doit être utilisé dans un ToastProvider");
  }
  return context;
}

/** Conteneur des toasts (affiché en bas à droite) */
function ToastContainer({ toasts, onSupprimer }: { toasts: Toast[]; onSupprimer: (id: string) => void }): ReactElement {
  if (toasts.length === 0) return <></>;

  return (
    <div className="ui-toast-container" role="region" aria-label="Notifications" aria-live="polite" aria-atomic="true">
      {toasts.map((toast) => (
        <ToastItem key={toast.id} toast={toast} onSupprimer={onSupprimer} />
      ))}
    </div>
  );
}

/** Toast individuel */
function ToastItem({ toast, onSupprimer }: { toast: Toast; onSupprimer: (id: string) => void }): ReactElement {
  const id = useId();
  const [visible, setVisible] = useState(true);
  const [survol, setSurvol] = useState(false);

  useEffect(() => {
    if (toast.duree === 0 || toast.duree === undefined) return;
    const delai = toast.duree ?? (toast.ton === "rouge" ? 0 : toast.ton === "orange" ? 6000 : 4000);
    if (delai <= 0) return;
    const timer = setTimeout(() => {
      setVisible(false);
      setTimeout(() => onSupprimer(toast.id), 200);
    }, delai);
    return () => clearTimeout(timer);
  }, [toast, onSupprimer]);

  if (!visible) return <></>;

  const role = toast.ton === "rouge" ? "alert" : "status";

  return (
    <div
      className={`ui-toast ui-toast--${toast.ton} ${survol ? "ui-toast--survol" : ""}`}
      role={role}
      aria-live={toast.ton === "rouge" ? "assertive" : "polite"}
      onMouseEnter={() => setSurvol(true)}
      onMouseLeave={() => setSurvol(false)}
    >
      <div className="ui-toast-icone" aria-hidden="true">
        {iconeToast(toast.ton)}
      </div>
      <div className="ui-toast-contenu">
        {toast.titre && <h3 className="ui-toast-titre">{toast.titre}</h3>}
        <p className="ui-toast-message">{toast.message}</p>
      </div>
      <div className="ui-toast-actions">
        {toast.action ? (
          <Bouton taille="small" variante="ghost" onClick={() => { toast.action!.onClick(); onSupprimer(toast.id); }}>
            {toast.action.label}
          </Bouton>
        ) : null}
        <button
          type="button"
          className="ui-toast-fermer"
          onClick={() => onSupprimer(toast.id)}
          aria-label="Fermer la notification"
        >
          <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
            <path d="M18 6 6 18M6 6l12 12" />
          </svg>
        </button>
      </div>
      <div className="ui-toast-barre" style={{ "--duree": `${toast.duree ?? 4000}ms` } as React.CSSProperties} aria-hidden="true" />
    </div>
  );
}

function iconeToast(ton: ToastTon): ReactElement {
  switch (ton) {
    case "vert":
      return <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round"><path d="M20 6 9 17l-5-5" /></svg>;
    case "orange":
      return <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" strokeLinejoin="round"><path d="M10.3 3.9 2.4 18a2 2 0 0 0 1.7 3h15.8a2 2 0 0 0 1.7-3L13.7 3.9a2 2 0 0 0-3.4 0z" /><path d="M12 9v4M12 17h.01" /></svg>;
    case "rouge":
      return <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round"><circle cx="12" cy="12" r="10" /><path d="M15 9 9 15M9 9l6 6" /></svg>;
    case "bleu":
      return <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" strokeLinejoin="round"><circle cx="12" cy="12" r="10" /><path d="M12 16v-4M12 8h.01" /></svg>;
    default:
      return <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" strokeLinejoin="round"><circle cx="12" cy="12" r="10" /><path d="M12 16v-4M12 8h.01" /></svg>;
  }
}

/** Fonctions utilitaires pour créer des toasts typés */
export const toast = {
  neutre: (message: string, options?: { titre?: string; action?: Toast["action"]; duree?: number }) => ({
    ton: "neutre" as const,
    message,
    ...options,
  }),
  succes: (message: string, options?: { titre?: string; action?: Toast["action"]; duree?: number }) => ({
    ton: "vert" as const,
    message,
    ...options,
  }),
  avertissement: (message: string, options?: { titre?: string; action?: Toast["action"]; duree?: number }) => ({
    ton: "orange" as const,
    message,
    ...options,
  }),
  erreur: (message: string, options?: { titre?: string; action?: Toast["action"]; duree?: number }) => ({
    ton: "rouge" as const,
    message,
    duree: 0,
    ...options,
  }),
  info: (message: string, options?: { titre?: string; action?: Toast["action"]; duree?: number }) => ({
    ton: "bleu" as const,
    message,
    ...options,
  }),
};