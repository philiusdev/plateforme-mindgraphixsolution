"use client";

import { useRef, useCallback } from "react";

export function useCallbackDebounce<T extends (...args: unknown[]) => void>(fn: T, delai: number): T {
  const timer = useRef<ReturnType<typeof setTimeout> | null>(null);
  return useCallback((...args: unknown[]) => {
    if (timer.current) clearTimeout(timer.current);
    timer.current = setTimeout(() => fn(...args), delai);
  }, [fn, delai]) as T;
}