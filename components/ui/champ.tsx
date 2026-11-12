"use client";

import type { ReactElement, ReactNode } from "react";

export function Champ({ libelle, erreur, children, aide }: { libelle: string; erreur?: string; children: ReactNode; aide?: string }) {
  return (
    <label className="ui-champ">
      <span className="ui-champ-label">{libelle}</span>
      {children}
      {erreur ? (
        <span className="ui-champ-erreur">{erreur}</span>
      ) : aide ? (
        <span className="ui-champ-aide">{aide}</span>
      ) : null}
    </label>
  );
}