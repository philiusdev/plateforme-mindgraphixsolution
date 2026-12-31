"use client";

import type {
  AnchorHTMLAttributes,
  ButtonHTMLAttributes,
  ForwardRefExoticComponent,
  MouseEventHandler,
  ReactElement,
  ReactNode,
  RefAttributes,
} from "react";

import "./tokens.css";
import "./bouton.css";

export type BoutonVariante = "primary" | "secondary" | "ghost" | "danger" | "text";
export type BoutonTaille = "small" | "default" | "large";

interface BoutonPropsCommuns {
  /** Contenu du bouton */
  children?: ReactNode;
  /** Variante visuelle */
  variante?: BoutonVariante;
  /** Taille du bouton */
  taille?: BoutonTaille;
  /** État désactivé */
  desactive?: boolean;
  /** État de chargement */
  chargement?: boolean;
  /** Icône à gauche du texte */
  icone?: ReactNode;
  /** Classes CSS additionnelles */
  className?: string;
  /** Forcer l'apparence danger (pour bouton secondary/ghost avec action destructive) */
  danger?: boolean;
}

interface BoutonPropsBouton extends BoutonPropsCommuns {
  href?: never;
  type?: ButtonHTMLAttributes<HTMLButtonElement>["type"];
  disabled?: boolean;
  onClick?: MouseEventHandler<HTMLButtonElement>;
}

interface BoutonPropsLien extends BoutonPropsCommuns {
  href: string;
  target?: AnchorHTMLAttributes<HTMLAnchorElement>["target"];
  rel?: AnchorHTMLAttributes<HTMLAnchorElement>["rel"];
  download?: AnchorHTMLAttributes<HTMLAnchorElement>["download"];
  onClick?: MouseEventHandler<HTMLAnchorElement>;
  type?: never;
  disabled?: never;
}

type BoutonProps = BoutonPropsBouton | BoutonPropsLien;

const CLASSE_VARIANTE: Record<BoutonVariante, string> = {
  primary: "ui-bouton",
  secondary: "ui-bouton-secondaire",
  ghost: "ui-bouton-fantome",
  danger: "ui-bouton-danger",
  text: "ui-bouton-texte",
};

const CLASSE_TAILLE: Record<BoutonTaille, string> = {
  small: "ui-bouton--small",
  default: "",
  large: "ui-bouton--large",
};

/**
 * Bouton primitif unifié — 5 variantes, 3 tailles, état chargement, icône.
 *
 * Remplace l'ancien Bouton et les classes globales .ui-bouton, .button-secondary,
 * .ui-bouton-fantome, .ui-bouton-danger, .text-button.
 *
 * Accessibilité :
 * - `aria-busy` en chargement
 * - `aria-disabled` quand désactivé
 * - `noopener noreferrer` automatique sur target="_blank"
 * - Focus visible via tokens CSS
 */
function BoutonBouton(props: BoutonPropsBouton, ref: React.Ref<HTMLButtonElement>): ReactElement {
  const {
    children,
    variante = "primary",
    taille = "default",
    desactive = false,
    chargement = false,
    icone,
    className,
    danger = false,
    type,
    disabled,
    onClick,
    ...attributs
  } = props;

  const estDesactive = (disabled ?? false) || desactive || chargement;
  const estDanger = danger || variante === "danger";

  const classes = [
    CLASSE_VARIANTE[variante],
    taille !== "default" ? CLASSE_TAILLE[taille] : null,
    icone && !children ? "ui-bouton--icone" : null,
    estDanger ? "ui-bouton--danger" : null,
    className,
  ].filter(Boolean).join(" ");

  const gestionClic = (event: React.MouseEvent<HTMLButtonElement>) => {
    if (estDesactive) {
      event.preventDefault();
      return;
    }
    onClick?.(event);
  };

  return (
    <button
      ref={ref}
      {...attributs}
      type={type ?? "button"}
      disabled={estDesactive || disabled}
      className={classes}
      onClick={gestionClic}
      aria-busy={chargement || undefined}
    >
      {chargement ? <span className="ui-bouton-chargement" aria-hidden="true" /> : null}
      {icone && !chargement ? <span className="ui-bouton-icone" aria-hidden="true">{icone}</span> : null}
      {children}
    </button>
  );
}

function BoutonLien(props: BoutonPropsLien, ref: React.Ref<HTMLAnchorElement>): ReactElement {
  const {
    children,
    variante = "primary",
    taille = "default",
    desactive = false,
    chargement = false,
    icone,
    className,
    danger = false,
    href,
    target,
    rel,
    download,
    onClick,
    ...attributs
  } = props;

  const estDesactive = desactive || chargement;
  const estDanger = danger || variante === "danger";

  const classes = [
    CLASSE_VARIANTE[variante],
    taille !== "default" ? CLASSE_TAILLE[taille] : null,
    icone && !children ? "ui-bouton--icone" : null,
    estDanger ? "ui-bouton--danger" : null,
    className,
  ].filter(Boolean).join(" ");

  // Gestion rel pour target="_blank"
  const relFinal = target === "_blank"
    ? [...new Set([...(rel?.split(/\s+/) ?? []), "noopener", "noreferrer"].filter(Boolean))].join(" ")
    : rel;

  const gestionClic = (event: React.MouseEvent<HTMLAnchorElement>) => {
    if (estDesactive) {
      event.preventDefault();
      return;
    }
    onClick?.(event);
  };

  return (
    <a
      ref={ref}
      {...attributs}
      href={estDesactive ? undefined : href}
      target={target}
      rel={relFinal}
      download={download}
      className={classes}
      aria-disabled={estDesactive || undefined}
      aria-busy={chargement || undefined}
      tabIndex={estDesactive ? -1 : undefined}
      onClick={gestionClic}
    >
      {chargement ? <span className="ui-bouton-chargement" aria-hidden="true" /> : null}
      {icone && !chargement ? <span className="ui-bouton-icone" aria-hidden="true">{icone}</span> : null}
      {children}
    </a>
  );
}

export const Bouton = (function BoutonComponent(props: BoutonProps, ref: React.Ref<HTMLButtonElement | HTMLAnchorElement>): ReactElement {
  if (props.href !== undefined) {
    return BoutonLien(props as BoutonPropsLien, ref as React.Ref<HTMLAnchorElement>);
  }
  return BoutonBouton(props as BoutonPropsBouton, ref as React.Ref<HTMLButtonElement>);
}) as ForwardRefExoticComponent<BoutonProps & RefAttributes<HTMLButtonElement | HTMLAnchorElement>>;

Bouton.displayName = "Bouton";

/** Composant pour groupe de boutons alignés */
export function GroupeBoutons({ children, className }: { children: ReactNode; className?: string }) {
  return (
    <div className={`ui-groupe-boutons ${className ?? ""}`} role="group">
      {children}
    </div>
  );
}