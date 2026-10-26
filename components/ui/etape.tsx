"use client";

import type { ReactElement } from "react";

export function Etape({ etapes, actuel }: { etapes: string[]; actuel: number }) {
  return (
    <ol style={{ display: "flex", gap: 8, listStyle: "none", padding: 0, margin: 0, flexWrap: "wrap" }}>
      {etapes.map((e, i) => (
        <li key={i} style={{ display: "flex", alignItems: "center", gap: 6 }}>
          <span
            style={{
              width: 22,
              height: 22,
              borderRadius: "50%",
              display: "inline-flex",
              alignItems: "center",
              justifyContent: "center",
              background: i < actuel ? "var(--success)" : i === actuel ? "var(--primary)" : "var(--surface-2)",
              color: i <= actuel ? "var(--sur-accent)" : "var(--muted)",
              fontSize: 12,
              fontWeight: 600,
            }}>
            {i + 1}
          </span>
          <span style={{ fontSize: 12, color: i === actuel ? "var(--ink)" : "var(--muted)" }}>{e}</span>
        </li>
      ))}
    </ol>
  );
}