"use client";

import type { ReactElement } from "react";

export function Puce({ libelle, onRetirer }: { libelle: string; onRetirer?: () => void }) {
  return (
    <span style={{ display: "inline-flex", alignItems: "center", gap: 4, padding: "2px 8px", borderRadius: 999, background: "var(--surface-2)", border: "1px solid var(--line)", fontSize: 12 }}>
      {libelle}
      {onRetirer ? (
        <button type="button" onClick={onRetirer} aria-label={`Retirer ${libelle}`} style={{ border: "none", background: "transparent", cursor: "pointer", padding: 0, lineHeight: 1 }}>
          ×
        </button>
      ) : null}
    </span>
  );
}