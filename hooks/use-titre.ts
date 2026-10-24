"use client";

import { useEffect } from "react";

export function useTitre(titre: string) {
  useEffect(() => {
    const precedent = document.title;
    document.title = titre;
    return () => {
      document.title = precedent;
    };
  }, [titre]);
}