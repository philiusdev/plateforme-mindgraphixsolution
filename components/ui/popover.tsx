"use client";

import { useEffect, useRef, useState, type ReactElement, type ReactNode } from "react";

export function Popover({ declencheur, contenu }: { declencheur: ReactElement; contenu: ReactNode }) {
  const [ouvert, setOuvert] = useState(false);
  const ref = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (!ouvert) return;
    function fermer(e: MouseEvent) {
      if (ref.current && !ref.current.contains(e.target as Node)) setOuvert(false);
    }
    document.addEventListener("mousedown", fermer);
    return () => document.removeEventListener("mousedown", fermer);
  }, [ouvert]);
  return (
    <div ref={ref} style={{ position: "relative", display: "inline-block" }}>
      <span onClick={() => setOuvert((v) => !v)}>{declencheur}</span>
      {ouvert ? (
        <div style={{ position: "absolute", top: "100%", left: 0, marginTop: 6, padding: 12, background: "var(--surface)", border: "1px solid var(--line-fort)", borderRadius: "var(--rayon)", boxShadow: "var(--ombre)", zIndex: 100, minWidth: 200 }}>
          {contenu}
        </div>
      ) : null}
    </div>
  );
}