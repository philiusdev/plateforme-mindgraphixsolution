"use client";

import { useState, useCallback } from "react";

export function useFile<T>(initial: T[] = []) {
  const [file, setFile] = useState<T[]>(initial);
  const enfiler = useCallback((v: T) => setFile((f) => [...f, v]), []);
  const defiler = useCallback(() => {
    let premier: T | undefined;
    setFile((f) => {
      premier = f[0];
      return f.slice(1);
    });
    return premier;
  }, []);
  const vider = useCallback(() => setFile([]), []);
  return { file, enfiler, defiler, vider };
}