"use client";

import { useEffect, useRef, useState, type ReactElement, type ReactNode } from "react";

export function Infobulle({ contenu, children }: { contenu: ReactNode; children: ReactElement }) {
  const [ouvert, setOuvert] = useState(false);
  const ref = useRef<HTMLSpanElement>(null);

  useEffect(() => {
    if (!ouvert) return;
    function fermer(e: MouseEvent) {
      if (ref.current && !ref.current.contains(e.target as Node)) setOuvert(false);
    }
    document.addEventListener("mousedown", fermer);
    return () => document.removeEventListener("mousedown", fermer);
  }, [ouvert]);

  return (
    <span
      ref={ref}
      style={{ position: "relative", display: "inline-block" }}
      onMouseEnter={() => setOuvert(true)}
      onMouseLeave={() => setOuvert(false)}
      onFocus={() => setOuvert(true)}
      onBlur={() => setOuvert(false)}>
      {children}
      {ouvert ? (
        <span
          role="tooltip"
          style={{
            position: "absolute",
            bottom: "100%",
            left: "50%",
            transform: "translateX(-50%)",
            marginBottom: 6,
            padding: "4px 8px",
            background: "var(--ink)",
            color: "var(--fond)",
            borderRadius: "var(--rayon)",
            fontSize: 12,
            whiteSpace: "nowrap",
            zIndex: 100,
            pointerEvents: "none",
          }}>
          {contenu}
        </span>
      ) : null}
    </span>
  );
}