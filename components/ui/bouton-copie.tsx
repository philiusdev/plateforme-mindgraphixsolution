"use client";

import { useState, type ReactElement } from "react";

export function BoutonCopie({ texte, libelle = "Copier" }: { texte: string; libelle?: string }) {
  const [copie, setCopie] = useState(false);
  return (
    <button
      type="button"
      onClick={async () => {
        try {
          await navigator.clipboard.writeText(texte);
          setCopie(true);
          setTimeout(() => setCopie(false), 1500);
        } catch {
          // ignore
        }
      }}
      style={{ padding: "4px 8px", borderRadius: "var(--rayon)", border: "1px solid var(--border)", background: "transparent", cursor: "pointer", fontSize: 12 }}>
      {copie ? "Copié" : libelle}
    </button>
  );
}