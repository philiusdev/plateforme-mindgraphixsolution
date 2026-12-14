"use client";

import type { ReactNode } from "react";

import styles from "./console.module.css";

/**
 * Les primitives visuelles de la console.
 *
 * L'onglet Sites a servi de référence : en-tête qui résume la page, indicateurs
 * compacts, puis panneaux et tableaux denses. Ces composants existent pour que
 * les autres onglets suivent la même direction sans recopier le balisage ni les
 * classes à chaque écran.
 */

export type TonKpi = "bleu" | "vert" | "orange" | "rouge" | "neutre";

const CLASSE_TON: Record<TonKpi, string> = {
  bleu: styles.kpiIconeBleu,
  vert: styles.kpiIconeVert,
  orange: styles.kpiIconeOrange,
  rouge: styles.kpiIconeRouge,
  neutre: styles.kpiIconeNeutre,
};

export type NomIcone =
  | "sites"
  | "espaces"
  | "boutique"
  | "users"
  | "ticket"
  | "facture"
  | "annonce"
  | "journal"
  | "securite"
  | "registre"
  | "agence"
  | "vitrine"
  | "activite"
  | "check"
  | "alerte"
  | "horloge"
  | "eclair"
  | "archive";

export function IconeConsole({ nom }: { nom: NomIcone }) {
  const trace = (() => {
    switch (nom) {
      case "sites":
        return <><circle cx="12" cy="12" r="9" /><path d="M3 12h18M12 3a15 15 0 0 1 0 18M12 3a15 15 0 0 0 0 18" /></>;
      case "espaces":
        return <><rect x="3" y="4" width="18" height="16" rx="2" /><path d="M3 9h18M9 9v11" /></>;
      case "boutique":
        return <><path d="M5 8h14l-1 12H6L5 8z" /><path d="M9 8V6a3 3 0 0 1 6 0v2" /></>;
      case "users":
        return <><path d="M16 20v-1.5a4 4 0 0 0-4-4H6a4 4 0 0 0-4 4V20" /><circle cx="9" cy="7" r="4" /><path d="M22 20v-1.5a4 4 0 0 0-3-3.87M16 3.13a4 4 0 0 1 0 7.75" /></>;
      case "ticket":
        return <><path d="M20 15a3 3 0 0 1-3 3H8l-4 3V6a3 3 0 0 1 3-3h10a3 3 0 0 1 3 3v9z" /><path d="M8 9h8M8 13h5" /></>;
      case "facture":
        return <><rect x="2" y="5" width="20" height="14" rx="2" /><path d="M2 10h20M6 15h3" /></>;
      case "annonce":
        return <><path d="m3 11 18-5v12L3 14v-3z" /><path d="M11.6 16.8a3 3 0 1 1-5.8-1.6" /></>;
      case "journal":
        return <><path d="M4 6h16M4 12h16M4 18h10" /></>;
      case "securite":
        return <><circle cx="8" cy="15" r="4" /><path d="m10.8 12.2 8.2-8.2M17 4l3 3M15 6l3 3" /></>;
      case "registre":
        return <><path d="M12 3 4 6v6c0 5 3.4 8 8 9 4.6-1 8-4 8-9V6l-8-3z" /><path d="m9 12 2 2 4-4" /></>;
      case "agence":
        return <><rect x="3" y="7" width="18" height="13" rx="2" /><path d="M8 7V5a2 2 0 0 1 2-2h4a2 2 0 0 1 2 2v2M3 12h18" /></>;
      case "vitrine":
        return <><rect x="3" y="4" width="18" height="16" rx="2" /><path d="M3 9h18M9 9v11" /></>;
      case "activite":
        return <><path d="M3 12h4l3-8 4 16 3-8h4" /></>;
      case "check":
        return <><path d="m5 12 5 5L20 7" /></>;
      case "alerte":
        return <><path d="M12 9v4M12 17h.01" /><path d="M10.3 3.9 2.4 18a2 2 0 0 0 1.7 3h15.8a2 2 0 0 0 1.7-3L13.7 3.9a2 2 0 0 0-3.4 0z" /></>;
      case "horloge":
        return <><circle cx="12" cy="12" r="9" /><path d="M12 7v5l3 2" /></>;
      case "eclair":
        return <><path d="M13 2 4 14h6l-1 8 9-12h-6l1-8z" /></>;
      case "archive":
        return <><rect x="3" y="4" width="18" height="4" rx="1" /><path d="M5 8v11a1 1 0 0 0 1 1h12a1 1 0 0 0 1-1V8M10 12h4" /></>;
      default:
        return <circle cx="12" cy="12" r="8" />;
    }
  })();

  return (
    <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.7" strokeLinecap="round" strokeLinejoin="round" focusable="false" aria-hidden="true">
      {trace}
    </svg>
  );
}

export function EnTeteConsole({
  surtitre,
  titre,
  compteur,
  description,
  actions,
}: {
  surtitre?: string;
  titre: string;
  compteur?: number | string;
  description?: ReactNode;
  actions?: ReactNode;
}) {
  return (
    <header className={styles.enteteSection}>
      <div className={styles.titreLigne}>
        <div className={styles.titreBloc}>
          {surtitre ? <span className={styles.surtitre}>{surtitre}</span> : null}
          <h2>
            {titre}
            {compteur !== undefined ? <span className={styles.compteurTitre}>{compteur}</span> : null}
          </h2>
          {description ? <p>{description}</p> : null}
        </div>
        {actions ? <div className={styles.actionsEntete}>{actions}</div> : null}
      </div>
    </header>
  );
}

export function GrilleKpi({ children, auto = false }: { children: ReactNode; auto?: boolean }) {
  return <div className={auto ? styles.kpiGridAuto : styles.kpiGrid}>{children}</div>;
}

export function KpiConsole({
  icone,
  ton = "neutre",
  libelle,
  valeur,
  note,
  notePrioritaire = false,
}: {
  icone?: NomIcone;
  ton?: TonKpi;
  libelle: string;
  valeur: ReactNode;
  note?: ReactNode;
  /** Note qui corrige la lecture (perimetre, formule) : jamais masquee sur mobile. */
  notePrioritaire?: boolean;
}) {
  // Valeur « — » : la note dit pourquoi la mesure manque, elle reste lisible
  // sur mobile avec les notes explicitement prioritaires.
  const notePrioritaireEffective = notePrioritaire || valeur === "—";
  return (
    <div className={styles.kpiCard}>
      {icone ? (
        <span className={`${styles.kpiIcone} ${CLASSE_TON[ton]}`} aria-hidden="true">
          <IconeConsole nom={icone} />
        </span>
      ) : null}
      <div className={styles.kpiContenu}>
        <span className={styles.kpiEntete}>{libelle}</span>
        <strong className={styles.kpiValeur}>{valeur}</strong>
        {note ? (
          <span
            className={styles.kpiNote}
            {...(notePrioritaireEffective ? { "data-note-prioritaire": true } : {})}>
            {note}
          </span>
        ) : null}
      </div>
    </div>
  );
}

export function PanneauConsole({
  id,
  titre,
  description,
  actions,
  children,
  sansEntete = false,
  sansPadding = false,
  className,
}: {
  id?: string;
  titre?: string;
  description?: ReactNode;
  actions?: ReactNode;
  children: ReactNode;
  sansEntete?: boolean;
  sansPadding?: boolean;
  className?: string;
}) {
  return (
    <section id={id} className={`${styles.panneau}${className ? ` ${className}` : ""}`}>
      {!sansEntete && (titre || actions) ? (
        <header className={styles.panneauEntete}>
          <div className={styles.panneauTitre}>
            {titre ? <h3>{titre}</h3> : null}
            {description ? <p>{description}</p> : null}
          </div>
          {actions ? <div className={styles.panneauActions}>{actions}</div> : null}
        </header>
      ) : null}
      <div className={`${styles.panneauCorps}${sansPadding ? ` ${styles.panneauCorpsSansPadding}` : ""}`}>
        {children}
      </div>
    </section>
  );
}

export function BarreFiltres({ children }: { children: ReactNode }) {
  return <div className={styles.barreFiltres}>{children}</div>;
}

export function GrilleCartes({ children }: { children: ReactNode }) {
  return <div className={styles.grilleCartes}>{children}</div>;
}

export function CarteConsole({
  titre,
  sousTitre,
  valeur,
  note,
  actions,
  children,
}: {
  titre?: ReactNode;
  sousTitre?: ReactNode;
  valeur?: ReactNode;
  note?: ReactNode;
  actions?: ReactNode;
  children?: ReactNode;
}) {
  return (
    <article className={styles.carte}>
      {titre || actions ? (
        <div className={styles.carteEntete}>
          <div>
            {titre ? <h3 className={styles.carteTitre}>{titre}</h3> : null}
            {sousTitre ? <p className={styles.carteSousTitre}>{sousTitre}</p> : null}
          </div>
          {actions ? <div className={styles.panneauActions}>{actions}</div> : null}
        </div>
      ) : null}
      {valeur !== undefined ? <strong className={styles.carteValeur}>{valeur}</strong> : null}
      {note ? <p className={styles.carteNote}>{note}</p> : null}
      {children}
    </article>
  );
}

export const classesConsole = styles;
