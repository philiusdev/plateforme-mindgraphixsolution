"use client";

import type { ReactElement, ReactNode } from "react";

import "./tokens.css";
import "./carte.css";
import { Bouton } from "./bouton";

interface CarteProps {
  /** Titre de la carte (optionnel) */
  titre?: ReactNode;
  /** Sous-titre / description */
  sousTitre?: ReactNode;
  /** Action principale dans l'en-tête (bouton, lien) */
  action?: ReactNode;
  /** Contenu principal */
  children?: ReactNode;
  /** Pied de carte */
  pied?: ReactNode;
  /** Classe CSS additionnelle */
  className?: string;
  /** Survol interactif (pointeur, ombre) */
  interactive?: boolean;
  /** Callback au clic (si interactive) */
  onClick?: () => void;
  /** Fond surélevé (surface-2 au lieu de surface) */
  surfelee?: boolean;
}

/**
 * Carte — conteneur neutre avec en-tête optionnelle, corps, pied.
 *
 * Variantes :
 * - Simple : corps seul
 * - Avec en-tête : titre + action
 * - Interactive : survol + clic
 * - Surélevée : fond surface-2 + ombre plus forte
 */
export function Carte({
  titre,
  sousTitre,
  action,
  children,
  pied,
  className,
  interactive = false,
  onClick,
  surfelee = false,
}: CarteProps): ReactElement {
  const classes = [
    "ui-carte",
    interactive ? "ui-carte--interactive" : null,
    surfelee ? "ui-carte--surfelee" : null,
    className,
  ].filter(Boolean).join(" ");

  const contenu = (
    <>
      {(titre || action) ? (
        <header className="ui-carte-entete">
          <div className="ui-carte-titre-bloc">
            {titre ? <h3 className="ui-carte-titre">{titre}</h3> : null}
            {sousTitre ? <p className="ui-carte-sous-titre">{sousTitre}</p> : null}
          </div>
          {action ? <div className="ui-carte-action">{action}</div> : null}
        </header>
      ) : null}
      <div className="ui-carte-corps">{children}</div>
      {pied ? <footer className="ui-carte-pied">{pied}</footer> : null}
    </>
  );

  if (interactive && onClick) {
    return (
      <article className={classes} tabIndex={0} role="button" onClick={onClick} onKeyDown={(e) => { if (e.key === "Enter" || e.key === " ") onClick(); }}>
        {contenu}
      </article>
    );
  }

  return <article className={classes}>{contenu}</article>;
}

/** Carte KPI — icône, label, valeur, note */
interface KpiCarteProps {
  /** Icône (SVG ou composant) */
  icone?: ReactNode;
  /** Ton de l'icône */
  ton?: "bleu" | "vert" | "orange" | "rouge" | "neutre";
  /** Libellé du KPI */
  libelle: string;
  /** Valeur principale */
  valeur: ReactNode;
  /** Note explicative */
  note?: ReactNode;
  /** Note prioritaire (toujours visible sur mobile) */
  notePrioritaire?: boolean;
  /** Action optionnelle */
  action?: ReactNode;
  className?: string;
}

const TON_ICONE: Record<Exclude<KpiCarteProps["ton"], undefined>, string> = {
  bleu: "ui-kpi-icone--bleu",
  vert: "ui-kpi-icone--vert",
  orange: "ui-kpi-icone--orange",
  rouge: "ui-kpi-icone--rouge",
  neutre: "ui-kpi-icone--neutre",
};

export function KpiCarte({
  icone,
  ton = "neutre",
  libelle,
  valeur,
  note,
  notePrioritaire = false,
  action,
  className,
}: KpiCarteProps): ReactElement {
  return (
    <article className={`ui-kpi-carte ${className ?? ""}`}>
      {icone ? (
        <div className={`ui-kpi-icone ${TON_ICONE[ton]}`} aria-hidden="true">
          {icone}
        </div>
      ) : null}
      <div className="ui-kpi-contenu">
        <span className="ui-kpi-libelle">{libelle}</span>
        <strong className="ui-kpi-valeur">{valeur}</strong>
        {note ? (
          <span className="ui-kpi-note" data-note-prioritaire={notePrioritaire ? "true" : undefined}>
            {note}
          </span>
        ) : null}
      </div>
      {action ? <div className="ui-kpi-action">{action}</div> : null}
    </article>
  );
}

/** Carte de données (pour grilles responsives) */
interface DonneeCarteProps {
  /** Titre principal de la carte */
  titre: ReactNode;
  /** Sous-titre */
  sousTitre?: ReactNode;
  /** Valeur mise en évidence */
  valeur?: ReactNode;
  /** Métadonnées (champs clé/valeur) */
  metadonnees?: Array<{ cle: string; valeur: ReactNode }>;
  /** Actions */
  actions?: ReactNode;
  /** Contenu libre */
  children?: ReactNode;
  className?: string;
}

export function DonneeCarte({
  titre,
  sousTitre,
  valeur,
  metadonnees,
  actions,
  children,
  className,
}: DonneeCarteProps): ReactElement {
  return (
    <article className={`ui-donnee-carte ${className ?? ""}`}>
      <header className="ui-donnee-carte-entete">
        <div>
          <h3 className="ui-donnee-carte-titre">{titre}</h3>
          {sousTitre ? <p className="ui-donnee-carte-sous-titre">{sousTitre}</p> : null}
        </div>
        {valeur !== undefined ? <strong className="ui-donnee-carte-valeur">{valeur}</strong> : null}
      </header>
      {metadonnees ? (
        <dl className="ui-donnee-carte-meta">
          {metadonnees.map(({ cle, valeur: val }) => (
            <div key={cle} className="ui-donnee-carte-champ">
              <dt>{cle}</dt>
              <dd>{val}</dd>
            </div>
          ))}
        </dl>
      ) : null}
      {children}
      {actions ? <footer className="ui-donnee-carte-actions">{actions}</footer> : null}
    </article>
  );
}