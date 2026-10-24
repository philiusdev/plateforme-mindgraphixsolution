"use client";

import type { ReactElement, ReactNode } from "react";

import type { Ton } from "./tableau";

/**
 * Pastille de statut, a tonalite MGS.
 *
 * L'ancien code criait sa couleur dans le nom de classe : `good`, `danger`,
 * `muted-badge`. Ici le ton est un parametre unique, associe a une classe,
 * ce qui evite de construire trois combinaisons en dur dans chaque ecran.
 * Le contraste de chaque ton (texte et fond) est homologue dans `globals.css`.
 */

const CLASSE_TON: Record<Ton, string> = {
  neutre: "ui-badge--neutre",
  vert: "ui-badge--vert",
  orange: "ui-badge--orange",
  rouge: "ui-badge--rouge",
  bleu: "ui-badge--bleu",
};

export function Badge({ ton = "neutre", children }: { ton?: Ton; children: ReactNode }): ReactElement {
  return <span className={`ui-badge ${CLASSE_TON[ton]}`}>{children}</span>;
}