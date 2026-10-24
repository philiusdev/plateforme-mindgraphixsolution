"use client";

import { useState, useCallback } from "react";

export function useStockageSession<T>(cle: string, initial: T) {
  const [valeur, setValeur] = useState<T>(() => {
    if (typeof window === "undefined") return initial;
    try {
      const brut = window.sessionStorage.getItem(cle);
      return brut ? (JSON.parse(brut) as T) : initial;
    } catch {
      return initial;
    }
  });

  const definir = useCallback((v: T | ((p: T) => T)) => {
    setValeur((precedent) => {
      const suivant = typeof v === "function" ? (v as (p: T) => T)(precedent) : v;
      try {
        window.sessionStorage.setItem(cle, JSON.stringify(suivant));
      } catch {
        // ignore
      }
      return suivant;
    });
  }, [cle]);

  return [valeur, definir] as const;
}