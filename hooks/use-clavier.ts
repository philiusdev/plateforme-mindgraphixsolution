"use client";

import { useEffect } from "react";

export function useClavier(handler: (e: KeyboardEvent) => void, actif = true) {
  useEffect(() => {
    if (!actif) return;
    window.addEventListener("keydown", handler);
    return () => window.removeEventListener("keydown", handler);
  }, [handler, actif]);
}