"use client";

import type { ReactElement } from "react";

export function FilAriane({ elements }: { elements: { libelle: string; href?: string }[] }) {
  return (
    <nav aria-label="Fil d'Ariane" style={{ fontSize: 13, color: "var(--muted)" }}>
      <ol style={{ display: "flex", gap: 6, listStyle: "none", padding: 0, margin: 0, flexWrap: "wrap" }}>
        {elements.map((e, i) => (
          <li key={i} style={{ display: "flex", alignItems: "center", gap: 6 }}>
            {i > 0 ? <span aria-hidden="true">/</span> : null}
            {e.href ? <a href={e.href}>{e.libelle}</a> : <span aria-current="page">{e.libelle}</span>}
          </li>
        ))}
      </ol>
    </nav>
  );
}