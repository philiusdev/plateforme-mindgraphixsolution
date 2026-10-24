"use client";

import { useEffect } from "react";

export function useTouche(touche: string, handler: () => void, actif = true) {
  useEffect(() => {
    if (!actif) return;
    function surTouche(e: KeyboardEvent) {
      if (e.key === touche) handler();
    }
    window.addEventListener("keydown", surTouche);
    return () => window.removeEventListener("keydown", surTouche);
  }, [touche, handler, actif]);
}