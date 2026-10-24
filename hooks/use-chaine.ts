"use client";

import { useState, useCallback } from "react";

export function useChaine(initial = "") {
  const [valeur, setValeur] = useState(initial);
  const vider = useCallback(() => setValeur(""), []);
  const majuscules = useCallback(() => setValeur((v) => v.toUpperCase()), []);
  const minuscules = useCallback(() => setValeur((v) => v.toLowerCase()), []);
  return { valeur, setValeur, vider, majuscules, minuscules };
}