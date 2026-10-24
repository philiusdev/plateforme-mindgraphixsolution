"use client";

import type { ReactElement, ReactNode } from "react";

export function Carte({ titre, children, action }: { titre?: string; children: ReactNode; action?: ReactNode }) {
  return (
    <section style={{ border: "1px solid var(--border)", borderRadius: "var(--rayon)", padding: 12, background: "var(--surface)" }}>
      {titre ? (
        <header style={{ display: "flex", justifyContent: "space-between", alignItems: "center", marginBottom: 8 }}>
          <h3 style={{ margin: 0, fontSize: 14 }}>{titre}</h3>
          {action}
        </header>
      ) : null}
      {children}
    </section>
  );
}