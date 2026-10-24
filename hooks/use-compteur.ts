"use client";

import { useState, useCallback } from "react";

export function useCompteur(initial = 0, pas = 1) {
  const [valeur, setValeur] = useState(initial);
  const incrementer = useCallback(() => setValeur((v) => v + pas), [pas]);
  const decrementer = useCallback(() => setValeur((v) => v - pas), [pas]);
  const reinitialiser = useCallback(() => setValeur(initial), [initial]);
  return { valeur, incrementer, decrementer, reinitialiser, setValeur };
}