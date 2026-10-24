"use client";

import { useState, useCallback } from "react";

export function useListe<T>(initial: T[] = []) {
  const [liste, setListe] = useState<T[]>(initial);
  const ajouter = useCallback((v: T) => setListe((l) => [...l, v]), []);
  const retirer = useCallback((i: number) => setListe((l) => l.filter((_, idx) => idx !== i)), []);
  const inverser = useCallback(() => setListe((l) => [...l].reverse()), []);
  const trier = useCallback((comparateur: (a: T, b: T) => number) => setListe((l) => [...l].sort(comparateur)), []);
  return { liste, setListe, ajouter, retirer, inverser, trier };
}