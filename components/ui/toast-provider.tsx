"use client";

import { createContext, useCallback, useContext, useState } from "react";

import { FileMessages } from "./bandeau";
import type { MessageBandeau } from "./bandeau";
import type { Ton } from "./tableau";

type ToastContextValue = {
  toast: (texte: string, ton?: Ton) => void;
};

const ToastContext = createContext<ToastContextValue | null>(null);

let compteur = 0;

export function ToastProvider({ children }: { children: React.ReactNode }) {
  const [messages, setMessages] = useState<MessageBandeau[]>([]);

  const effacer = useCallback((id: number) => {
    setMessages((prev) => prev.filter((m) => m.id !== id));
  }, []);

  const toast = useCallback((texte: string, ton: Ton = "neutre") => {
    const id = ++compteur;
    setMessages((prev) => [...prev, { id, ton, texte }]);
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
