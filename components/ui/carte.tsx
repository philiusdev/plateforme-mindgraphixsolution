"use client";

import type { ReactElement, ReactNode } from "react";

export function Carte({ titre, children, action }: { titre?: string; children: ReactNode; action?: ReactNode }) {
  return (
    <section className="ui-carte">
      {titre ? (
        <header className="ui-carte-entete">
          <h3 className="ui-carte-titre">{titre}</h3>
          {action}
        </header>
      ) : null}
      <div className="ui-carte-contenu">{children}</div>
    </section>
  );
}