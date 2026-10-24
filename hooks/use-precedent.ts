"use client";

import { useEffect, useRef } from "react";

export function usePrecedent<T>(valeur: T): T | undefined {
  const ref = useRef<T | undefined>(undefined);
  useEffect(() => {
    ref.current = valeur;
  });
  // eslint-disable-next-line react-hooks/refs
  return ref.current;
}