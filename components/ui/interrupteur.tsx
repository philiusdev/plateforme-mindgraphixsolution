"use client";

import { useId, type ReactElement } from "react";

export function Interrupteur({ coche, onChange, libelle }: {
  coche: boolean;
  onChange: (v: boolean) => void;
  libelle: string;
}): ReactElement {
  const id = useId();

  return (
    <div className="ui-interrupteur">
      <button
        type="button"
        className="ui-interrupteur-controle"
        role="switch"
        aria-checked={coche}
        aria-labelledby={id}
        onClick={() => onChange(!coche)}
      />
      <span id={id} className="ui-interrupteur-libelle">
        {libelle}
      </span>
    </div>
  );
}