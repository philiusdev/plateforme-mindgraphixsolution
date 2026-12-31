"use client";

import * as React from "react";
import { useId } from "react";
import type { ForwardRefExoticComponent, InputHTMLAttributes, ReactElement, ReactNode, RefAttributes, SelectHTMLAttributes, TextareaHTMLAttributes } from "react";

import "./tokens.css";
import "./champ.css";
import { Bouton } from "./bouton";

export type ChampTaille = "small" | "default" | "large";

interface ChampPropsCommuns {
  /** Libellé du champ (requis pour l'accessibilité) */
  libelle: string;
  /** Texte d'aide affiché sous le champ */
  aide?: string;
  /** Message d'erreur — remplace l'aide quand présent */
  erreur?: string;
  /** Taille du champ */
  taille?: ChampTaille;
  /** État désactivé */
  desactive?: boolean;
  /** Indique si le champ est requis */
  requis?: boolean;
  /** Identifiant unique (généré si absent) */
  id?: string;
  /** Contenu additionnel à droite du champ (ex: bouton, icône) */
  addendum?: ReactNode;
}

type InputProps = ChampPropsCommuns &
  Omit<InputHTMLAttributes<HTMLInputElement>, keyof ChampPropsCommuns | "children"> & {
    type?: InputHTMLAttributes<HTMLInputElement>["type"];
    ref?: React.Ref<HTMLInputElement>;
  };

type SelectProps = ChampPropsCommuns &
  Omit<SelectHTMLAttributes<HTMLSelectElement>, keyof ChampPropsCommuns | "children"> & {
    ref?: React.Ref<HTMLSelectElement>;
  };

type TextareaProps = ChampPropsCommuns &
  Omit<TextareaHTMLAttributes<HTMLTextAreaElement>, keyof ChampPropsCommuns | "children"> & {
    ref?: React.Ref<HTMLTextAreaElement>;
  };

/**
 * Champ de formulaire unifié — label, aide, erreur, addendum.
 *
 * États : default, focus, erreur, désactivé
 * Tailles : small (36px), default (44px), large (52px)
 * Accessibilité : label associé via htmlFor, aria-describedby pour aide/erreur,
 * aria-invalid en erreur, aria-required si requis.
 */
function ChampInterne({
  libelle,
  aide,
  erreur,
  taille = "default",
  desactive = false,
  requis = false,
  id: idProp,
  addendum,
  children,
  className,
  ...attributs
}: {
  libelle: string;
  aide?: string;
  erreur?: string;
  taille?: ChampTaille;
  desactive?: boolean;
  requis?: boolean;
  id?: string;
  addendum?: ReactNode;
  children: ReactNode;
  className?: string;
  [key: string]: unknown;
}) {
  const generatedId = useId();
  const id = idProp ?? generatedId;
  const aideId = `${id}-aide`;
  const erreurId = `${id}-erreur`;
  const aErreur = Boolean(erreur);
  const descritPar = [aErreur ? erreurId : null, aide && !aErreur ? aideId : null].filter(Boolean).join(" ") || undefined;

  const classes = [
    "ui-champ",
    taille !== "default" ? `ui-champ--${taille}` : null,
    aErreur ? "ui-champ--erreur" : null,
    desactive ? "ui-champ--desactive" : null,
    addendum ? "ui-champ--avec-addendum" : null,
    className,
  ].filter(Boolean).join(" ");

  return (
    <div className={classes}>
      <label htmlFor={id} className="ui-champ-label">
        {libelle}
        {requis && <span className="ui-champ-requis" aria-hidden="true">*</span>}
      </label>

      <div className="ui-champ-conteneur">
        {React.isValidElement(children) ? (
          React.cloneElement(children as ReactElement, {
            ...attributs,
            id,
            disabled: desactive,
            "aria-describedby": descritPar,
            "aria-invalid": aErreur || undefined,
            "aria-required": requis || undefined,
            className: `ui-champ-controle ${((children as ReactElement).props as { className?: string }).className ?? ""}`,
          } as Record<string, unknown>)
        ) : (
          children
        )}
        {addendum ? <div className="ui-champ-addendum">{addendum}</div> : null}
      </div>

      {erreur ? (
        <p id={erreurId} className="ui-champ-erreur" role="alert">
          {erreur}
        </p>
      ) : aide ? (
        <p id={aideId} className="ui-champ-aide">
          {aide}
        </p>
      ) : null}
    </div>
  );
}

/** Champ texte (input) */
interface ChampInputProps extends InputProps {
  children?: never;
}

export const Champ = ((props: ChampInputProps, ref: React.Ref<HTMLInputElement>) => {
  const { ...rest } = props;
  return (
    <ChampInterne ref={ref} {...rest}>
      <input {...rest} />
    </ChampInterne>
  );
}) as ForwardRefExoticComponent<ChampInputProps & RefAttributes<HTMLInputElement>>;

Champ.displayName = "Champ";

/** Champ select (liste déroulante) */
interface ChampSelectProps extends SelectProps {
  children: ReactNode;
}

export const ChampSelect = ((props: ChampSelectProps, ref: React.Ref<HTMLSelectElement>) => {
  const { children, ...rest } = props;
  return (
    <ChampInterne ref={ref} {...rest}>
      <select {...rest}>{children}</select>
    </ChampInterne>
  );
}) as ForwardRefExoticComponent<ChampSelectProps & RefAttributes<HTMLSelectElement>>;

ChampSelect.displayName = "ChampSelect";

/** Champ textarea */
interface ChampTextareaProps extends TextareaProps {
  children?: ReactNode;
}

export const ChampTextarea = ((props: ChampTextareaProps, ref: React.Ref<HTMLTextAreaElement>) => {
  const { children, ...rest } = props;
  return (
    <ChampInterne ref={ref} {...rest}>
      <textarea {...rest}>{children}</textarea>
    </ChampInterne>
  );
}) as ForwardRefExoticComponent<ChampTextareaProps & RefAttributes<HTMLTextAreaElement>>;

ChampTextarea.displayName = "ChampTextarea";

/** Groupe de champs alignés horizontalement */
export function GroupeChamps({ children, className }: { children: ReactNode; className?: string }) {
  return <div className={`ui-groupe-champs ${className ?? ""}`}>{children}</div>;
}

/** Grille de champs (responsive) */
export function GrilleChamps({ children, colonnes = 2, className }: { children: ReactNode; colonnes?: number; className?: string }) {
  return (
    <div
      className={`ui-grille-champs ${className ?? ""}`}
      style={{ "--grille-colonnes": colonnes } as React.CSSProperties}
    >
      {children}
    </div>
  );
}