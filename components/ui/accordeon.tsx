"use client";

import { useState, type ReactElement, type ReactNode } from "react";

export function Accordeon({ titre, children, ouvertParDefaut = false }: { titre: string; children: ReactNode; ouvertParDefaut?: boolean }) {
  const [ouvert, setOuvert] = useState(ouvertParDefaut);
  return (
    <div style={{ border: "1px solid var(--border)", borderRadius: "var(--rayon)", overflow: "hidden" }}>
      <button
        type="button"
        onClick={() => setOuvert((v) => !v)}
        aria-expanded={ouvert}
        style={{ width: "100%", textAlign: "left", padding: "10px 12px", background: "var(--surface)", border: "none", cursor: "pointer", fontWeight: 600 }}>
        {titre}
      </button>
      {ouvert ? <div style={{ padding: 12 }}>{children}</div> : null}
    </div>
  );
}