"use client";

import { useEffect, useState } from "react";

export function useMediaQuery(requete: string): boolean {
  const [correspond, setCorrespond] = useState(() => {
    if (typeof window === "undefined") return false;
    return window.matchMedia(requete).matches;
  });
  useEffect(() => {
    const mq = window.matchMedia(requete);
    const handler = (e: MediaQueryListEvent) => setCorrespond(e.matches);
    mq.addEventListener("change", handler);
    return () => mq.removeEventListener("change", handler);
  }, [requete]);
  return correspond;
}