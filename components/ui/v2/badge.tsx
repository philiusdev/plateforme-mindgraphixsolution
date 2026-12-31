"use client";

import type { ReactElement, ReactNode } from "react";

import "./tokens.css";
import "./badge.css";

export type BadgeTon = "neutre" | "vert" | "orange" | "rouge" | "bleu";

interface BadgeProps {
  /** Ton de la pastille — détermine la couleur */
  ton?: BadgeTon;
  /** Libellé affiché (requis pour l'accessibilité) */
  children: ReactNode;
  /** Classes CSS additionnelles */
  className?: string;
  /** Taille de la pastille */
  taille?: "small" | "default";
}

/**
 * Badge (pastille de statut) — toujours avec libellé lisible.
 *
 * La couleur accompagne le texte, ne le remplace jamais.
 * 5 tons : neutre, vert, orange, rouge, bleu
 * 2 tailles : small, default
 */
export function Badge({ ton = "neutre", children, className, taille = "default" }: BadgeProps): ReactElement {
  return (
    <span
      className={`ui-badge ui-badge--${ton} ${taille !== "default" ? `ui-badge--${taille}` : ""} ${className ?? ""}`}
      role="status"
      aria-label={typeof children === "string" ? children : undefined}
    >
      {children}
    </span>
  );
}

/** Badge avec point indicateur (pour statuts en temps réel) */
export function BadgeAvecPoint({
  ton = "neutre",
  children,
  className,
  actif = true,
}: BadgeProps & { actif?: boolean }): ReactElement {
  return (
    <span
      className={`ui-badge ui-badge--${ton} ui-badge--avec-point ${className ?? ""}`}
      role="status"
      aria-label={typeof children === "string" ? children : undefined}
    >
      {actif && <span className="ui-badge-point" aria-hidden="true" />}
      {children}
    </span>
  );
}

/** Badge numéroté (compteur) */
export function BadgeCompteur({
  valeur,
  ton = "neutre",
  max = 99,
  className,
}: {
  valeur: number;
  ton?: BadgeTon;
  max?: number;
  className?: string;
}): ReactElement {
  const affiche = valeur > max ? `${max}+` : String(valeur);
  return (
    <span
      className={`ui-badge ui-badge--${ton} ui-badge--compteur ${className ?? ""}`}
      role="status"
      aria-label={`${valeur} ${valeur > 1 ? "éléments" : "élément"}`}
    >
      {affiche}
    </span>
  );
}