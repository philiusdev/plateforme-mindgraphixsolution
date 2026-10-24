"use client";

import { useEffect } from "react";

export function useClicPartout(handler: (e: MouseEvent) => void, actif = true) {
  useEffect(() => {
    if (!actif) return;
    document.addEventListener("click", handler);
    return () => document.removeEventListener("click", handler);
  }, [handler, actif]);
}