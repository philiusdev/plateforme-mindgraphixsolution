"use client";

import { useEffect, useState } from "react";

export function useDebounce<T>(valeur: T, delai: number): T {
  const [debounced, setDebounced] = useState(valeur);
  useEffect(() => {
    const t = setTimeout(() => setDebounced(valeur), delai);
    return () => clearTimeout(t);
  }, [valeur, delai]);
  return debounced;
}