"use client";

import type { ReactElement } from "react";

export function Puce({ libelle, onRetirer }: { libelle: string; onRetirer?: () => void }) {
  return (
    <span className="ui-puce">
      {libelle}
      {onRetirer ? (
        <button type="button" onClick={onRetirer} aria-label={`Retirer ${libelle}`} className="ui-puce-retirer">
          ×
        </button>
      ) : null}
    </span>
  );
}