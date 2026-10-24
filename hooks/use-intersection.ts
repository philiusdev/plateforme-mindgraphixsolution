"use client";

import { useEffect, useRef, useState } from "react";

export function useIntersection<T extends HTMLElement = HTMLElement>(options?: IntersectionObserverInit) {
  const ref = useRef<T>(null);
  const [visible, setVisible] = useState(false);
  useEffect(() => {
    const el = ref.current;
    if (!el) return;
    const obs = new IntersectionObserver((entries) => {
      setVisible(entries.some((e) => e.isIntersecting));
    }, options);
    obs.observe(el);
    return () => obs.disconnect();
  }, [options]);
  return { ref, visible };
}