"use client";

import { useEffect, useState } from "react";

export function useCompteARebours(initial: number) {
  const [restant, setRestant] = useState(initial);
  useEffect(() => {
    if (restant <= 0) return;
    const id = setTimeout(() => setRestant((r) => r - 1), 1000);
    return () => clearTimeout(id);
  }, [restant]);
  const reinitialiser = () => setRestant(initial);
  return { restant, reinitialiser, termine: restant <= 0 };
}