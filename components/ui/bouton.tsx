"use client";

import type {
  AnchorHTMLAttributes,
  ButtonHTMLAttributes,
  HTMLAttributes,
  MouseEventHandler,
  ReactElement,
  ReactNode,
} from "react";

/**
 * Bouton unifie de la console MGS.
 *
 * Remplace l'assemblage a la main de classes `.button-secondary`, `.text-button`,
 * ou des styles inline dans chaque ecran. Une seule variante, un seul comportement,
 * une seule apparence partout, selon les tokens du produit.
 *
 * Variantes :
 *  - `primary` (defaut) : action principale, fond accent MGS, texte sur-accent
 *  - `secondary` : bouton secondaire, bordure ligne, fond transparent
 *  - `ghost` : action discrete, sans fond ni bordure visible, apparait au survol
 *  - `danger` : action destructive, ton rouge
 *  - `text` : lien d'action, sans fond ni bordure
 *
 * La hauteur par defaut est de 36px sur grand ecran et d'au moins 44px sur mobile.
 * Toutes les variantes partagent le meme rayon (--rayon) et les memes transitions.
 *
 * Quand `href` est fournie, le composant rend un `<a>` au lieu d`un `<button>`.
 */

type Variante = "primary" | "secondary" | "ghost" | "danger" | "text";
type Taille = "default" | "small" | "large";

type PropsCommunes = {
  enfants?: ReactNode;
  children?: ReactNode;
  variante?: Variante;
  taille?: Taille;
  desactive?: boolean;
  chargement?: boolean;
  icone?: ReactNode;
  className?: string;
  danger?: boolean;
};

type BoutonProps = PropsCommunes &
  Omit<HTMLAttributes<HTMLElement>, keyof PropsCommunes | "children" | "onClick"> & {
    href?: string;
    type?: ButtonHTMLAttributes<HTMLButtonElement>["type"];
    disabled?: boolean;
    onClick?: MouseEventHandler<HTMLElement>;
  } &
  Pick<AnchorHTMLAttributes<HTMLAnchorElement>, "target" | "rel" | "download"> &
  Pick<ButtonHTMLAttributes<HTMLButtonElement>, "form" | "formAction" | "formEncType" | "formMethod" | "formNoValidate" | "formTarget" | "name" | "value">;

/**
 * Bouton unifie de la console MGS.
 */
export function Bouton(props: BoutonProps): ReactElement {
  const {
    enfants,
    children,
    variante = "primary",
    taille = "default",
    desactive = false,
    chargement = false,
    icone,
    className,
    danger = false,
    href,
    type,
    disabled,
    onClick,
    tabIndex,
    ...attributs
  } = props;
  const contenu = children ?? enfants;
  const classeVariante: Record<Variante, string> = {
    primary: "ui-bouton",
    secondary: "button-secondary",
    ghost: "ui-bouton-fantome",
    danger: "ui-bouton-danger",
    text: "text-button",
  };

  const classeTaille = taille !== "default" ? `ui-bouton--${taille}` : undefined;
  const classes = [
    classeVariante[variante],
    classeTaille,
    danger ? "danger" : undefined,
    className,
  ].filter(Boolean).join(" ");

  if (href !== undefined) {
    const lienDesactive = disabled || desactive || chargement;
    return (
      <a
        {...attributs}
        href={lienDesactive ? undefined : href}
        className={classes}
        onClick={lienDesactive ? undefined : onClick}
        tabIndex={lienDesactive ? -1 : tabIndex}
        aria-disabled={lienDesactive || undefined}
        aria-busy={chargement || undefined}>
        {chargement ? (
          <span className="ui-bouton-chargement" aria-hidden="true" />
        ) : null}
        {icone && !chargement ? <span className="ui-bouton-icone">{icone}</span> : null}
        {contenu}
      </a>
    );
  }

  return (
    <button
      {...attributs}
      type={type ?? "button"}
      disabled={disabled || desactive || chargement}
      className={classes}
      onClick={onClick}
      tabIndex={tabIndex}
      aria-busy={chargement || undefined}
    >
      {chargement ? (
        <span className="ui-bouton-chargement" aria-hidden="true" />
      ) : null}
      {icone && !chargement ? <span className="ui-bouton-icone">{icone}</span> : null}
      {contenu}
    </button>
  );
}
