"use client";

import { useRef, useCallback } from "react";

export function useCallbackThrottle<T extends (...args: unknown[]) => void>(fn: T, delai: number): T {
  const dernier = useRef(0);
  return useCallback((...args: unknown[]) => {
    const now = Date.now();
    if (now - dernier.current >= delai) {
      dernier.current = now;
      fn(...args);
    }
  }, [fn, delai]) as T;
}