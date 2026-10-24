"use client";

import { useState, useCallback } from "react";

export function useBascule(initial = false) {
  const [valeur, setValeur] = useState(initial);
  const basculer = useCallback(() => setValeur((v) => !v), []);
  const activer = useCallback(() => setValeur(true), []);
  const desactiver = useCallback(() => setValeur(false), []);
  return { valeur, basculer, activer, desactiver, setValeur };
}