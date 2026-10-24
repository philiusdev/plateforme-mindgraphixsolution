"use client";

import { useEffect, useState } from "react";

export function useInactif(delai = 60000): boolean {
  const [inactif, setInactif] = useState(false);
  useEffect(() => {
    let timer: ReturnType<typeof setTimeout>;
    const reset = () => {
      setInactif(false);
      clearTimeout(timer);
      timer = setTimeout(() => setInactif(true), delai);
    };
    const events = ["mousemove", "keydown", "scroll", "touchstart"];
    events.forEach((e) => window.addEventListener(e, reset, { passive: true }));
    reset();
    return () => {
      events.forEach((e) => window.removeEventListener(e, reset));
      clearTimeout(timer);
    };
  }, [delai]);
  return inactif;
}