"use client";

import { useEffect } from "react";

export function useBlocageDefilement(actif: boolean) {
  useEffect(() => {
    if (!actif) return;
    const precedent = document.body.style.overflow;
    document.body.style.overflow = "hidden";
    return () => {
      document.body.style.overflow = precedent;
    };
  }, [actif]);
}