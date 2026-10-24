"use client";

import { useState, useCallback } from "react";

export function useCarte<K, V>(initial?: [K, V][]) {
  const [carte, setCarte] = useState<Map<K, V>>(new Map(initial));
  const definir = useCallback((k: K, v: V) => setCarte((m) => new Map(m).set(k, v)), []);
  const retirer = useCallback((k: K) => setCarte((m) => {
    const n = new Map(m);
    n.delete(k);
    return n;
  }), []);
  const vider = useCallback(() => setCarte(new Map()), []);
  const obtenir = useCallback((k: K) => carte.get(k), [carte]);
  return { carte, definir, retirer, vider, obtenir };
}