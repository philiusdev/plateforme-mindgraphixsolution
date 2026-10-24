"use client";

import { useEffect, useState } from "react";

export type Densite = "confort" | "compact";

export function useDensite() {
  const [densite, setDensite] = useState<Densite>(() => {
    if (typeof window === "undefined") return "confort";
    const v = window.localStorage.getItem("mgs:densite");
    return v === "compact" ? "compact" : "confort";
  });
  useEffect(() => {
    document.documentElement.dataset.densite = densite;
    try {
      window.localStorage.setItem("mgs:densite", densite);
    } catch {
      // ignore
    }
  }, [densite]);
  const basculer = () => setDensite((d) => (d === "compact" ? "confort" : "compact"));
  return { densite, setDensite, basculer };
}