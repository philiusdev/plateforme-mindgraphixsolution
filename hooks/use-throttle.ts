"use client";

import { useEffect, useRef, useState } from "react";

export function useThrottle<T>(valeur: T, delai: number): T {
  const [throttled, setThrottled] = useState(valeur);
  const dernier = useRef(0);
  useEffect(() => {
    const now = Date.now();
    if (now - dernier.current >= delai) {
      dernier.current = now;
      setThrottled(valeur);
    }
  }, [valeur, delai]);
  return throttled;
}