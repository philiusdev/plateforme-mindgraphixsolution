"use client";

import { useEffect, useRef } from "react";

export function useEcouteur<K extends keyof WindowEventMap>(
  evenement: K,
  handler: (e: WindowEventMap[K]) => void,
  cible: Window | Document | HTMLElement | null = typeof window !== "undefined" ? window : null,
) {
  const ref = useRef(handler);
  useEffect(() => {
    ref.current = handler;
  });
  useEffect(() => {
    if (!cible) return;
    const listener = (e: Event) => ref.current(e as WindowEventMap[K]);
    cible.addEventListener(evenement, listener);
    return () => cible.removeEventListener(evenement, listener);
  }, [evenement, cible]);
}