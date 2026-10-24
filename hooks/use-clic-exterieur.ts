"use client";

import { useEffect, type RefObject } from "react";

export function useClicExterieur(ref: RefObject<HTMLElement | null>, handler: () => void, actif = true) {
  useEffect(() => {
    if (!actif) return;
    function surClic(e: MouseEvent) {
      if (ref.current && !ref.current.contains(e.target as Node)) handler();
    }
    document.addEventListener("mousedown", surClic);
    return () => document.removeEventListener("mousedown", surClic);
  }, [ref, handler, actif]);
}