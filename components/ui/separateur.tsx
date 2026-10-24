"use client";

import type { ReactElement } from "react";

export function Separateur({ libelle }: { libelle?: string }) {
  if (!libelle) {
    return <hr style={{ border: "none", borderTop: "1px solid var(--border)", margin: "8px 0" }} />;
  }
  return (
    <div style={{ display: "flex", alignItems: "center", gap: 8, margin: "8px 0" }}>
      <hr style={{ flex: 1, border: "none", borderTop: "1px solid var(--border)" }} />
      <span style={{ fontSize: 12, color: "var(--muted)" }}>{libelle}</span>
      <hr style={{ flex: 1, border: "none", borderTop: "1px solid var(--border)" }} />
    </div>
  );
}