"use client";

import { useState, useCallback } from "react";

export function useCopie() {
  const [copie, setCopie] = useState(false);
  const copier = useCallback(async (texte: string) => {
    try {
      await navigator.clipboard.writeText(texte);
      setCopie(true);
      setTimeout(() => setCopie(false), 1500);
      return true;
    } catch {
      setCopie(false);
      return false;
    }
  }, []);
  return { copie, copier };
}