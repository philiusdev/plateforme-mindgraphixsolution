"use client";

import { useEffect } from "react";

export function useEffectAsync(effect: () => Promise<void | (() => void)>, deps: unknown[]) {
  useEffect(() => {
    let cleanup: void | (() => void);
    let annule = false;
    (async () => {
      const r = await effect();
      if (annule) {
        if (typeof r === "function") r();
      } else {
        cleanup = r;
      }
    })();
    return () => {
      annule = true;
      if (typeof cleanup === "function") cleanup();
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, deps);
}