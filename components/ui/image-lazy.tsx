"use client";

import { useEffect, useRef, useState, type ReactElement } from "react";

export function ImageLazy({ src, alt, largeur, hauteur }: { src: string; alt: string; largeur?: number; hauteur?: number }) {
  const ref = useRef<HTMLImageElement>(null);
  const [visible, setVisible] = useState(false);
  useEffect(() => {
    const el = ref.current;
    if (!el) return;
    const obs = new IntersectionObserver((entries) => {
      if (entries.some((e) => e.isIntersecting)) setVisible(true);
    });
    obs.observe(el);
    return () => obs.disconnect();
  }, []);
  return (
    // eslint-disable-next-line @next/next/no-img-element
    <img
      ref={ref}
      src={visible ? src : undefined}
      alt={alt}
      width={largeur}
      height={hauteur}
      loading="lazy"
      style={{ width: largeur, height: hauteur, objectFit: "cover", background: "var(--surface-2)" }}
    />
  );
}