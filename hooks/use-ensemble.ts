"use client";

import { useState, useCallback } from "react";

export function useEnsemble<T>(initial?: T[]) {
  const [ensemble, setEnsemble] = useState<Set<T>>(new Set(initial));
  const ajouter = useCallback((v: T) => setEnsemble((s) => new Set(s).add(v)), []);
  const retirer = useCallback((v: T) => setEnsemble((s) => {
    const n = new Set(s);
    n.delete(v);
    return n;
  }), []);
  const basculer = useCallback((v: T) => setEnsemble((s) => {
    const n = new Set(s);
    if (n.has(v)) n.delete(v);
    else n.add(v);
    return n;
  }), []);
  const vider = useCallback(() => setEnsemble(new Set()), []);
  return { ensemble, ajouter, retirer, basculer, vider };
}