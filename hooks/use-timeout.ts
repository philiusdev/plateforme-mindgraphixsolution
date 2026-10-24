"use client";

import { useEffect, useRef } from "react";

export function useTimeout(callback: () => void, delai: number | null) {
  const ref = useRef(callback);
  useEffect(() => {
    ref.current = callback;
  });
  useEffect(() => {
    if (delai === null) return;
    const id = setTimeout(() => ref.current(), delai);
    return () => clearTimeout(id);
  }, [delai]);
}