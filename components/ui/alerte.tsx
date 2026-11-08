"use client";

import type { ReactElement, ReactNode } from "react";
import type { Ton } from "./tableau";

export function Alerte({ ton = "neutre", titre, children }: { ton?: Ton; titre?: string; children?: ReactNode }) {
  return (
    <div role="alert" className={`ui-alerte ui-alerte--${ton}`}>
      {titre ? <p className="ui-alerte-titre">{titre}</p> : null}
      {children ? <div className="ui-alerte-contenu">{children}</div> : null}
    </div>
  );
}