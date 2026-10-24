"use client";

import { useEffect, useRef } from "react";

export function useEffectMiseAJour(effect: () => void | (() => void), deps: unknown[]) {
  const premier = useRef(true);
  useEffect(() => {
    if (premier.current) {
      premier.current = false;
      return;
    }
    return effect();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, deps);
}