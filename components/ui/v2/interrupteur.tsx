"use client";

import type { ForwardRefExoticComponent, ReactElement, RefAttributes } from "react";

import "./tokens.css";
import "./interrupteur.css";

export type InterrupteurTaille = "small" | "default";

interface InterrupteurProps {
  /** État coché */
  checked?: boolean;
  /** État par défaut (non contrôlé) */
  defaultChecked?: boolean;
  /** Callback de changement */
  onChange?: (checked: boolean) => void;
  /** Libellé (pour accessibilité, lu par lecteur d'écran) */
  label?: string;
  /** Identifiant unique */
  id?: string;
  /** État désactivé */
  disabled?: boolean;
  /** Taille */
  taille?: InterrupteurTaille;
  /** Classes CSS additionnelles */
  className?: string;
  /** Nom pour formulaire */
  name?: string;
  /** Valeur pour formulaire */
  value?: string;
}

/**
 * Interrupteur (Switch) — bouton toggle accessible.
 *
 * Role: switch, aria-checked
 * L'état actif se lit dans le curseur ET la position, pas seulement la couleur.
 * Supporte controlled et uncontrolled.
 */
export const Interrupteur = ((props: InterrupteurProps, ref: React.Ref<HTMLButtonElement>) => {
  const {
    checked,
    defaultChecked = false,
    onChange,
    label,
    id: idProp,
    disabled = false,
    taille = "default",
    className,
    name,
    value,
  } = props;

  const id = idProp ?? `interrupteur-${Math.random().toString(36).slice(2, 9)}`;
  const estControle = checked !== undefined;
  const [etatInterne, setEtatInterne] = React.useState(defaultChecked);
  const estActif = estControle ? checked : etatInterne;

  const gestionClic = () => {
    if (disabled) return;
    const nouveau = !estActif;
    if (!estControle) setEtatInterne(nouveau);
    onChange?.(nouveau);
  };

  const gestionClavier = (event: React.KeyboardEvent<HTMLButtonElement>) => {
    if (event.key === " " || event.key === "Enter") {
      event.preventDefault();
      gestionClic();
    }
  };

  const classes = [
    "ui-interrupteur",
    taille !== "default" ? `ui-interrupteur--${taille}` : null,
    estActif ? "ui-interrupteur--actif" : null,
    disabled ? "ui-interrupteur--desactive" : null,
    className,
  ].filter(Boolean).join(" ");

  return (
    <div className="ui-interrupteur-conteneur">
      <button
        ref={ref}
        type="button"
        role="switch"
        aria-checked={estActif}
        aria-disabled={disabled || undefined}
        aria-label={label}
        id={id}
        name={name}
        value={value}
        className={classes}
        onClick={gestionClic}
        onKeyDown={gestionClavier}
        disabled={disabled}
        tabIndex={disabled ? -1 : 0}
      >
        <span className="ui-interrupteur-piste" aria-hidden="true">
          <span className="ui-interrupteur-curseur" aria-hidden="true" />
        </span>
        <span className="visually-hidden">{label}</span>
      </button>
      {label && <label htmlFor={id} className="ui-interrupteur-label">{label}</label>}
    </div>
  );
}) as ForwardRefExoticComponent<InterrupteurProps & RefAttributes<HTMLButtonElement>>;

Interrupteur.displayName = "Interrupteur";

import * as React from "react";

/** Checkbox accessible */
export interface CheckboxProps {
  checked?: boolean;
  defaultChecked?: boolean;
  onChange?: (checked: boolean) => void;
  label?: string;
  id?: string;
  disabled?: boolean;
  indeterminate?: boolean;
  name?: string;
  value?: string;
  className?: string;
}

export const Checkbox = ((props: CheckboxProps, ref: React.Ref<HTMLInputElement>) => {
  const { checked, defaultChecked = false, onChange, label, id: idProp, disabled = false, indeterminate, name, value, className } = props;
  const id = idProp ?? `checkbox-${Math.random().toString(36).slice(2, 9)}`;
  const estControle = checked !== undefined;
  const [etatInterne, setEtatInterne] = React.useState(defaultChecked);
  const estCoche = estControle ? checked : etatInterne;

  const inputRef = React.useRef<HTMLInputElement>(null);
  const refMerged = React.useCallback((node: HTMLInputElement | null) => {
    inputRef.current = node;
    if (ref && typeof ref === "function") ref(node);
    else if (ref) ref.current = node;
  }, [ref]);

  React.useEffect(() => {
    if (inputRef.current && indeterminate !== undefined) {
      inputRef.current.indeterminate = indeterminate;
    }
  }, [indeterminate]);

  const gestionChangement = (event: React.ChangeEvent<HTMLInputElement>) => {
    if (!estControle) setEtatInterne(event.target.checked);
    onChange?.(event.target.checked);
  };

  const classes = ["ui-checkbox", indeterminate ? "ui-checkbox--indeterminate" : null, disabled ? "ui-checkbox--desactive" : null, className].filter(Boolean).join(" ");

  return (
    <div className="ui-checkbox-conteneur">
      <input
        ref={refMerged}
        type="checkbox"
        id={id}
        name={name}
        value={value}
        checked={estCoche}
        onChange={gestionChangement}
        disabled={disabled}
        className={classes}
        aria-describedby={label ? undefined : id}
      />
      {label && <label htmlFor={id} className="ui-checkbox-label">{label}</label>}
    </div>
  );
}) as ForwardRefExoticComponent<CheckboxProps & RefAttributes<HTMLInputElement>>;

Checkbox.displayName = "Checkbox";

/** Radio accessible */
export interface RadioProps {
  checked?: boolean;
  defaultChecked?: boolean;
  onChange?: (checked: boolean) => void;
  label?: string;
  id?: string;
  disabled?: boolean;
  name?: string;
  value?: string;
  className?: string;
}

export const Radio = ((props: RadioProps, ref: React.Ref<HTMLInputElement>) => {
  const { checked, defaultChecked = false, onChange, label, id: idProp, disabled = false, name, value, className } = props;
  const id = idProp ?? `radio-${Math.random().toString(36).slice(2, 9)}`;
  const estControle = checked !== undefined;
  const [etatInterne, setEtatInterne] = React.useState(defaultChecked);
  const estCoche = estControle ? checked : etatInterne;

  const gestionChangement = (event: React.ChangeEvent<HTMLInputElement>) => {
    if (!estControle) setEtatInterne(event.target.checked);
    onChange?.(event.target.checked);
  };

  const classes = ["ui-radio", disabled ? "ui-radio--desactive" : null, className].filter(Boolean).join(" ");

  return (
    <div className="ui-radio-conteneur">
      <input
        ref={ref}
        type="radio"
        id={id}
        name={name}
        value={value}
        checked={estCoche}
        onChange={gestionChangement}
        disabled={disabled}
        className={classes}
      />
      {label && <label htmlFor={id} className="ui-radio-label">{label}</label>}
    </div>
  );
}) as ForwardRefExoticComponent<RadioProps & RefAttributes<HTMLInputElement>>;

Radio.displayName = "Radio";