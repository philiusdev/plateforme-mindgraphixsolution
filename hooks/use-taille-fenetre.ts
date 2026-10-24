"use client";

import { useEffect, useState } from "react";

export function useTailleFenetre() {
  const [taille, setTaille] = useState(() => ({
    largeur: typeof window === "undefined" ? 0 : window.innerWidth,
    hauteur: typeof window === "undefined" ? 0 : window.innerHeight,
  }));
  useEffect(() => {
    function maj() {
      setTaille({ largeur: window.innerWidth, hauteur: window.innerHeight });
    }
    window.addEventListener("resize", maj);
    return () => window.removeEventListener("resize", maj);
  }, []);
  return taille;
}