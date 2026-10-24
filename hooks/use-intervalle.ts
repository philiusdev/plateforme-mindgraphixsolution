"use client";

import { useEffect, useRef } from "react";

export function useIntervalle(callback: () => void, delai: number | null) {
  const ref = useRef(callback);
  useEffect(() => {
    ref.current = callback;
  });
  useEffect(() => {
    if (delai === null) return;
    const id = setInterval(() => ref.current(), delai);
    return () => clearInterval(id);
  }, [delai]);
}