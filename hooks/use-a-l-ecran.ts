"use client";

import { useEffect, useState, type RefObject } from "react";

export function useALecran<T extends HTMLElement = HTMLElement>(ref: RefObject<T | null>, seuil = 0.1): boolean {
  const [visible, setVisible] = useState(false);
  useEffect(() => {
    const el = ref.current;
    if (!el) return;
    const obs = new IntersectionObserver(([e]) => setVisible(e.isIntersecting), { threshold: seuil });
    obs.observe(el);
    return () => obs.disconnect();
  }, [ref, seuil]);
  return visible;
}