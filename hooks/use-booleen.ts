"use client";

import { useState, useCallback } from "react";

export function useBooleen(initial = false) {
  const [valeur, setValeur] = useState(initial);
  const vrai = useCallback(() => setValeur(true), []);
  const faux = useCallback(() => setValeur(false), []);
  const basculer = useCallback(() => setValeur((v) => !v), []);
  return { valeur, vrai, faux, basculer, setValeur };
}