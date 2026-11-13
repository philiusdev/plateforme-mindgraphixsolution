"use client";

import type { ReactElement } from "react";

export function Progression({ valeur, max = 100, libelle }: { valeur: number; max?: number; libelle?: string }) {
  const pct = Math.max(0, Math.min(100, (valeur / max) * 100));
  return (
    <div role="progressbar" aria-valuenow={valeur} aria-valuemin={0} aria-valuemax={max} aria-label={libelle} style={{ width: "100%", height: 6, background: "var(--surface-2)", borderRadius: 999, overflow: "hidden" }}>
      <div style={{ width: `${pct}%`, height: "100%", background: "var(--primary)", transition: "width var(--ui-motion-fast, 160ms) ease" }} />
    </div>
  );
}