"use client";

import { useEffect, useRef } from "react";

export function useMonte(): () => boolean {
  const monte = useRef(false);
  useEffect(() => {
    monte.current = true;
    return () => {
      monte.current = false;
    };
  }, []);
  return () => monte.current;
}