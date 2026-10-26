"use client";

import type { ReactElement } from "react";

export function Note({ valeur, max = 5, onChange }: { valeur: number; max?: number; onChange?: (v: number) => void }) {
  return (
    <div role="radiogroup" aria-label="Note" style={{ display: "inline-flex", gap: 2 }}>
      {Array.from({ length: max }, (_, i) => i + 1).map((n) => (
        <button
          key={n}
          type="button"
          onClick={() => onChange?.(n)}
          aria-checked={n <= valeur}
          role="radio"
          style={{ border: "none", background: "transparent", cursor: onChange ? "pointer" : "default", color: n <= valeur ? "var(--warning)" : "var(--line-fort)", fontSize: 16, padding: 0 }}>
          ★
        </button>
      ))}
    </div>
  );
}