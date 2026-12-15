"use client";

import type {
  AnchorHTMLAttributes,
  ButtonHTMLAttributes,
  HTMLAttributes,
  MouseEventHandler,
  ReactElement,
  ReactNode,
} from "react";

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
    target,
    rel,
    download,
    ...attributs
  } = props;
  const contenu = children ?? enfants;
  const estDesactive = disabled || desactive || chargement;
  const classeVariante: Record<Variante, string> = {
    primary: "ui-bouton",
    secondary: "button-secondary",
    ghost: "ui-bouton-fantome",
    danger: "ui-bouton-danger",
    text: "text-button",
  };
  const classeTaille = taille !== "default" ? `ui-bouton--${taille}` : undefined;
  const classeIconeSeule = icone && !contenu ? "ui-bouton--icone" : undefined;
  const classes = [
    classeVariante[variante],
    classeTaille,
    classeIconeSeule,
    danger ? "danger" : undefined,
    className,
  ].filter(Boolean).join(" ");

  // Un `_blank` ne doit jamais laisser la page ouverte lire `window.opener` :
  // le composant impose `noopener noreferrer` et fusionne le `rel` de
  // l'appelant au lieu de compter sur chaque appelant pour y penser. Aucun
  // appelant ne passe `target` aujourd'hui ; le garde-fou ferme le trou
  // avant le premier appelant qui l'oublierait.
  const relPose =
    target === "_blank"
      ? [...new Set([...(rel?.split(/\s+/) ?? []), "noopener", "noreferrer"].filter(Boolean))].join(" ")
      : rel;

  if (href !== undefined) {
    return (
      <a
        {...attributs}
        href={estDesactive ? undefined : href}
        target={target}
        rel={relPose}
        download={download}
        className={classes}
        aria-disabled={estDesactive || undefined}
        aria-busy={chargement || undefined}
        tabIndex={estDesactive ? -1 : undefined}
        onClick={(event) => {
          if (estDesactive) {
            event.preventDefault();
            return;
          }
          onClick?.(event);
        }}>
        {chargement ? <span className="ui-bouton-chargement" aria-hidden="true" /> : null}
        {icone && !chargement ? <span className="ui-bouton-icone">{icone}</span> : null}
        {contenu}
      </a>
    );
  }

  return (
    <button
      {...attributs}
      type={type ?? "button"}
      disabled={estDesactive}
      className={classes}
      onClick={onClick}
      aria-busy={chargement || undefined}
    >
      {chargement ? <span className="ui-bouton-chargement" aria-hidden="true" /> : null}
      {icone && !chargement ? <span className="ui-bouton-icone">{icone}</span> : null}
      {contenu}
    </button>
  );
}
