"use client";

import { useRef, useState, useEffect } from "react";

export function useMesure<T extends HTMLElement = HTMLElement>() {
  const ref = useRef<T>(null);
  const [rect, setRect] = useState({ width: 0, height: 0, top: 0, left: 0 });
  useEffect(() => {
    const el = ref.current;
    if (!el) return;
    const maj = () => {
      const r = el.getBoundingClientRect();
      setRect({ width: r.width, height: r.height, top: r.top, left: r.left });
    };
    maj();
    const ro = new ResizeObserver(maj);
    ro.observe(el);
    return () => ro.disconnect();
  }, []);
  return { ref, rect };
}