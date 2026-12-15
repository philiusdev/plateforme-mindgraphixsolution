"use client";

import { createContext, useCallback, useContext, useState } from "react";

import { FileMessages } from "./bandeau";
import type { LienBandeau, MessageBandeau } from "./bandeau";
import type { Ton } from "./tableau";

type ToastContextValue = {
  toast: (texte: string, ton?: Ton, lien?: LienBandeau) => void;
};

const ToastContext = createContext<ToastContextValue | null>(null);

let compteur = 0;

/** Au-dela, la pile cache la page qu'elle commente : les plus anciens partent. */
const TOASTS_MAX = 4;

export function ToastProvider({ children }: { children: React.ReactNode }) {
  const [messages, setMessages] = useState<MessageBandeau[]>([]);

  const effacer = useCallback((id: number) => {
    setMessages((prev) => prev.filter((m) => m.id !== id));
  }, []);

  /**
   * Un message deja affiche n'est pas empile une seconde fois : il repart du
   * debut, en bas de la pile. Cinq « Connexion rétablie » de suite apres un
   * reseau instable ne disaient rien de plus que le premier.
   *
   * Quand la pile deborde, les messages qui partiraient seuls sont retires
   * avant les alertes rouges, qui attendent qu'on les lise. Le message qui
   * vient d'arriver n'est jamais celui qu'on retire.
   */
  const toast = useCallback((texte: string, ton: Ton = "neutre", lien?: LienBandeau) => {
    if (!texte) return;
    const id = ++compteur;
    setMessages((prev) => {
      const liste = [...prev.filter((m) => m.ton !== ton || m.texte !== texte), { id, ton, texte, lien }];
      while (liste.length > TOASTS_MAX) {
        const ancien = liste.slice(0, -1).findIndex((m) => m.ton !== "rouge");
        liste.splice(ancien === -1 ? 0 : ancien, 1);
      }
      return liste;
    });
  }, []);

  return (
    <ToastContext.Provider value={{ toast }}>
      {children}
      <div className="ui-toast-region" aria-live="polite">
        <FileMessages messages={messages} onEffacer={effacer} />
      </div>
    </ToastContext.Provider>
  );
}

export function useToast(): ToastContextValue {
  const ctx = useContext(ToastContext);
  if (!ctx) throw new Error("useToast doit etre utilise dans un ToastProvider");
  return ctx;
}
