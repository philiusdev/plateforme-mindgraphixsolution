"use client";

import type { ReactElement } from "react";

export function ListeDeroulante<T extends string>({ valeur, onChange, options, libelle }: {
  valeur: T;
  onChange: (v: T) => void;
  options: { valeur: T; libelle: string }[];
  libelle?: string;
}) {
  return (
    <label style={{ display: "inline-flex", alignItems: "center", gap: 8 }}>
      {libelle ? <span style={{ fontSize: 12, color: "var(--muted)" }}>{libelle}</span> : null}
      <select value={valeur} onChange={(e) => onChange(e.target.value as T)} style={{ padding: "6px 8px", borderRadius: "var(--rayon)", border: "1px solid var(--line-fort)", background: "var(--surface)" }}>
        {options.map((o) => (
          <option key={o.valeur} value={o.valeur}>{o.libelle}</option>
        ))}
      </select>
    </label>
  );
}