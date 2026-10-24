"use client";

import { useEffect, useRef } from "react";

export function useEffectComparaisonProfonde(effect: () => void | (() => void), deps: unknown[]) {
  const ref = useRef<unknown[]>(deps);
  // eslint-disable-next-line react-hooks/refs
  const modifie = !deps.every((d, i) => Object.is(d, ref.current[i]));
  // eslint-disable-next-line react-hooks/refs
  if (modifie) ref.current = deps;
  useEffect(() => {
    if (!modifie) return;
    return effect();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [modifie]);
}