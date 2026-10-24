"use client";

import { useRef, useCallback } from "react";

export function useAppuiLong(handler: () => void, delai = 500) {
  const timer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const commencer = useCallback(() => {
    timer.current = setTimeout(handler, delai);
  }, [handler, delai]);
  const annuler = useCallback(() => {
    if (timer.current) clearTimeout(timer.current);
    timer.current = null;
  }, []);
  return { onMouseDown: commencer, onMouseUp: annuler, onMouseLeave: annuler, onTouchStart: commencer, onTouchEnd: annuler };
}