"use client";

import type { ReactElement, ReactNode } from "react";

export function Champ({ libelle, erreur, children, aide }: { libelle: string; erreur?: string; children: ReactNode; aide?: string }) {
  return (
    <label style={{ display: "flex", flexDirection: "column", gap: 4 }}>
      <span style={{ fontSize: 13, fontWeight: 600 }}>{libelle}</span>
      {children}
      {erreur ? <span style={{ fontSize: 12, color: "var(--danger)" }}>{erreur}</span> : aide ? <span style={{ fontSize: 12, color: "var(--muted)" }}>{aide}</span> : null}
    </label>
  );
}