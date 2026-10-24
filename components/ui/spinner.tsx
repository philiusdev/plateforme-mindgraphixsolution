"use client";

import type { ReactElement } from "react";

export function Spinner({ taille = 16, libelle = "Chargement" }: { taille?: number; libelle?: string }) {
  return (
    <span role="status" aria-label={libelle} style={{ display: "inline-flex", alignItems: "center", gap: 8 }}>
      <span
        aria-hidden="true"
        style={{
          width: taille,
          height: taille,
          border: "2px solid var(--border)",
          borderTopColor: "var(--primary)",
          borderRadius: "50%",
          display: "inline-block",
          animation: "mgs-spin 0.8s linear infinite",
        }}
      />
      <style>{`@keyframes mgs-spin { to { transform: rotate(360deg); } }`}</style>
    </span>
  );
}