"use client";

import type { ReactElement, ReactNode } from "react";
import type { Ton } from "./tableau";

const COULEUR: Record<Ton, string> = {
  neutre: "var(--ink)",
  vert: "var(--success)",
  orange: "var(--warning)",
  rouge: "var(--danger)",
  bleu: "var(--info)",
};

export function Alerte({ ton = "neutre", titre, children }: { ton?: Ton; titre?: string; children?: ReactNode }) {
  return (
    <div role="alert" style={{ border: "1px solid var(--border)", borderLeft: `4px solid ${COULEUR[ton]}`, borderRadius: "var(--rayon)", padding: 12, background: "var(--surface)" }}>
      {titre ? <p style={{ margin: 0, fontWeight: 600, color: COULEUR[ton] }}>{titre}</p> : null}
      {children ? <div style={{ marginTop: titre ? 4 : 0 }}>{children}</div> : null}
    </div>
  );
}