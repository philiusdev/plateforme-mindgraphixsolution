"use client";

import type { ReactElement } from "react";

/**
 * Etat d'attente inline pour les actions qui prennent du temps.
 */
export function Spinner({
  taille = 16,
  libelle = "Chargement",
}: {
  taille?: number;
  libelle?: string;
}): ReactElement {
  return (
    <span
      className="ui-spinner"
      role="status"
      aria-live="polite"
      aria-label={libelle}
      style={{ width: taille, height: taille }}
    />
  );
}
