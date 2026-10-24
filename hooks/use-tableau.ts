"use client";

import { useState, useCallback } from "react";

export function useTableau<T>(initial: T[] = []) {
  const [tableau, setTableau] = useState<T[]>(initial);
  const ajouter = useCallback((v: T) => setTableau((t) => [...t, v]), []);
  const retirer = useCallback((i: number) => setTableau((t) => t.filter((_, idx) => idx !== i)), []);
  const vider = useCallback(() => setTableau([]), []);
  const mettreAJour = useCallback((i: number, v: T) => setTableau((t) => t.map((x, idx) => (idx === i ? v : x))), []);
  return { tableau, setTableau, ajouter, retirer, vider, mettreAJour };
}