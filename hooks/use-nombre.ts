"use client";

import { useState, useCallback } from "react";

export function useNombre(initial = 0) {
  const [valeur, setValeur] = useState(initial);
  const incrementer = useCallback(() => setValeur((v) => v + 1), []);
  const decrementer = useCallback(() => setValeur((v) => v - 1), []);
  const reinitialiser = useCallback(() => setValeur(initial), [initial]);
  return { valeur, setValeur, incrementer, decrementer, reinitialiser };
}