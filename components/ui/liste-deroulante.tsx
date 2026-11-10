"use client";

import type { ReactElement } from "react";

export function ListeDeroulante<T extends string>({ valeur, onChange, options, libelle }: {
  valeur: T;
  onChange: (v: T) => void;
  options: { valeur: T; libelle: string }[];
  libelle: string;
}): ReactElement {
  return (
    <label className="ui-select-field">
      <span className="ui-select-libelle">{libelle}</span>
      <select
        className="ui-select"
        value={valeur}
        onChange={(event) => {
          const option = options.find((choix) => choix.valeur === event.target.value);
          if (option) onChange(option.valeur);
        }}>
        {options.map((o) => (
          <option key={o.valeur} value={o.valeur}>{o.libelle}</option>
        ))}
      </select>
    </label>
  );
}