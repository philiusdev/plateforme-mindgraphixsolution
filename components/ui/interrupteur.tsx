"use client";

import type { ReactElement } from "react";

export function Interrupteur({ coche, onChange, libelle }: { coche: boolean; onChange: (v: boolean) => void; libelle?: string }) {
  return (
    <label style={{ display: "inline-flex", alignItems: "center", gap: 8, cursor: "pointer" }}>
      <button
        type="button"
        role="switch"
        aria-checked={coche}
        onClick={() => onChange(!coche)}
        style={{
          width: 36,
          height: 20,
          borderRadius: 999,
          border: "none",
          background: coche ? "var(--primary)" : "var(--line-fort)",
          position: "relative",
          cursor: "pointer",
          transition: "background 0.2s ease",
        }}>
        <span
          style={{
            position: "absolute",
            top: 2,
            left: coche ? 18 : 2,
            width: 16,
            height: 16,
            borderRadius: "50%",
            background: "var(--ink)",
            transition: "left 0.2s ease",
          }}
        />
      </button>
      {libelle ? <span>{libelle}</span> : null}
    </label>
  );
}