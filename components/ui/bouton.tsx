"use client";

import type { ButtonHTMLAttributes, ReactElement, ReactNode } from "react";

/**
 * Bouton unifie de la console MGS.
 *
 * Remplace l'assemblage a la main de classes `.button-secondary`, `.text-button`,
 * ou des styles inline dans chaque ecran. Une seule variante, un seul comportement,
 * une seule apparence partout : comme dans Vercel / GitHub.
 *
 * Variantes :
 *  - `primary` (defaut) : action principale, fond accent MGS, texte sur-accent
 *  - `secondary` : bouton secondaire, bordure ligne, fond transparent
 *  - `ghost` : action discrete, sans fond ni bordure visible, apparait au survol
 *  - `danger` : action destructive, ton rouge
 *  - `text` : lien d'action, sans fond ni bordure
 *
 * Toutes les variantes partagent la meme hauteur (36px), le meme rayon (--rayon)
 * et les meme transitions, pour une apparence cohérente dans la console.
 */
export function Bouton({
  enfants,
  variante = "primary",
  taille = "default",
  desactive = false,
  chargement = false,
  icone,
  disabled,
  className,
  type = "button",
  ...props
}: {
  enfants?: ReactNode;
  variante?: "primary" | "secondary" | "ghost" | "danger" | "text";
  taille?: "default" | "small" | "large";
  desactive?: boolean;
  chargement?: boolean;
  icone?: ReactNode;
} & ButtonHTMLAttributes<HTMLButtonElement>): ReactElement {
  const classeVariante = {
    primary: "ui-bouton",
    secondary: "button-secondary",
    ghost: "ui-bouton-fantome",
    danger: "ui-bouton-danger",
    text: "text-button",
  }[variante];

  const classeTaille = taille !== "default" ? `ui-bouton--${taille}` : undefined;

  return (
    <button
      {...props}
      type={type}
      disabled={desactive || chargement || disabled}
      className={[classeVariante, classeTaille, className].filter(Boolean).join(" ")}
      aria-busy={chargement || undefined}
    >
      {chargement ? (
        <span className="ui-bouton-chargement" aria-hidden="true" />
      ) : null}
      {icone && !chargement ? <span className="ui-bouton-icone">{icone}</span> : null}
      {enfants}
    </button>
  );
}
