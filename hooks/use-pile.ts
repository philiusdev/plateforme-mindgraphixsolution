"use client";

import { useState, useCallback } from "react";

export function usePile<T>(initial: T[] = []) {
  const [pile, setPile] = useState<T[]>(initial);
  const empiler = useCallback((v: T) => setPile((p) => [...p, v]), []);
  const depiler = useCallback(() => {
    let dernier: T | undefined;
    setPile((p) => {
      dernier = p[p.length - 1];
      return p.slice(0, -1);
    });
    return dernier;
  }, []);
  const vider = useCallback(() => setPile([]), []);
  return { pile, empiler, depiler, vider };
}