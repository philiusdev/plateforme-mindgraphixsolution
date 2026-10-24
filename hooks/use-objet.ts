"use client";

import { useState, useCallback } from "react";

export function useObjet<T extends object>(initial: T) {
  const [valeur, setValeur] = useState<T>(initial);
  const fusionner = useCallback((partiel: Partial<T>) => setValeur((v) => ({ ...v, ...partiel })), []);
  const reinitialiser = useCallback(() => setValeur(initial), [initial]);
  return { valeur, setValeur, fusionner, reinitialiser };
}