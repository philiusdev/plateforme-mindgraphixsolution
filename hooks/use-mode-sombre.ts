"use client";

import { useEffect, useState } from "react";

export function useModeSombre() {
  const [sombre, setSombre] = useState(() => {
    if (typeof window === "undefined") return false;
    return document.documentElement.classList.contains("dark");
  });
  useEffect(() => {
    const obs = new MutationObserver(() => {
      setSombre(document.documentElement.classList.contains("dark"));
    });
    obs.observe(document.documentElement, { attributes: true, attributeFilter: ["class"] });
    return () => obs.disconnect();
  }, []);
  const basculer = () => {
    const next = !sombre;
    document.documentElement.classList.toggle("dark", next);
    try {
      localStorage.setItem("theme", next ? "dark" : "light");
    } catch {
      // ignore
    }
    setSombre(next);
  };
  return { sombre, basculer };
}