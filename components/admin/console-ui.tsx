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
  | "archive"
  | "maison"
  | "tableau"
  | "utilisateurs"
  | "etoile"
  | "bouclier"
  | "code"
  | "parametres"
  | "cle"
  | "aide"
  | "documentation"
  | "support"
  | "chevron-bas"
  | "chevron-haut"
  | "x"
  | "loupe"
  | "cloche"
  | "plus"
  | "actualiser"
  | "theme"
  | "deconnexion"
  | "coche"
  | "menu"
  | "utilisateur"
  | "message"
  | "commande"
  | "carte"
  | "oeil"
  | "modifier"
  | "telecharger"
  | "imprimer"
  | "corbeille"
  | "carte-credit";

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
      case "maison":
        return <><path d="M3 9l9-7 9 7v11a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2z" /><path d="M9 22V12h6v10" /></>;
      case "tableau":
        return <><rect x="3" y="3" width="7" height="7" rx="1" /><rect x="14" y="3" width="7" height="7" rx="1" /><rect x="3" y="14" width="7" height="7" rx="1" /><rect x="14" y="14" width="7" height="7" rx="1" /></>;
      case "utilisateurs":
        return <><path d="M17 21v-2a4 4 0 0 0-4-4H5a4 4 0 0 0-4 4v2" /><circle cx="9" cy="7" r="4" /><path d="M23 21v-2a4 4 0 0 0-3-3.87M16 3.13a4 4 0 0 1 0 7.75" /></>;
      case "etoile":
        return <><polygon points="12 2 15.09 8.26 22 9.27 17 14.14 18.18 21.02 12 17.77 5.82 21.02 7 14.14 2 9.27 8.91 8.26 12 2" /></>;
      case "bouclier":
        return <><path d="M12 22s8-4 8-10V5l-8-3-8 3v7c0 6 8 10 8 10z" /></>;
      case "code":
        return <><polyline points="16 18 22 12 16 6" /><polyline points="8 6 2 12 8 18" /></>;
      case "parametres":
        return <><circle cx="12" cy="12" r="3" /><path d="M19.4 15a1.65 1.65 0 0 0 .33 1.82l.06.06a2 2 0 0 1 0 2.83 2 2 0 0 1-2.83 0l-.06-.06a1.65 1.65 0 0 0-1.82-.33 1.65 1.65 0 0 0-1 1.51V21a2 2 0 0 1-2 2 2 2 0 0 1-2-2v-.09A1.65 1.65 0 0 0 9 19.4a1.65 1.65 0 0 0-1.82.33l-.06.06a2 2 0 0 1-2.83 0 2 2 0 0 1 0-2.83l.06-.06a1.65 1.65 0 0 0 .33-1.82 1.65 1.65 0 0 0-1.51-1H3a2 2 0 0 1-2-2 2 2 0 0 1 2-2h.09A1.65 1.65 0 0 0 4.6 9a1.65 1.65 0 0 0-.33-1.82l-.06-.06a2 2 0 0 1 0-2.83 2 2 0 0 1 2.83 0l.06.06a1.65 1.65 0 0 0 1.82.33H9a1.65 1.65 0 0 0 1-1.51V3a2 2 0 0 1 2-2 2 2 0 0 1 2 2v.09a1.65 1.65 0 0 0 1 1.51 1.65 1.65 0 0 0 1.82-.33l.06-.06a2 2 0 0 1 2.83 0 2 2 0 0 1 0 2.83l-.06.06a1.65 1.65 0 0 0-.33 1.82V9a1.65 1.65 0 0 0 1.51 1H21a2 2 0 0 1 2 2 2 2 0 0 1-2 2h-.09a1.65 1.65 0 0 0-1.51 1z" /></>;
      case "cle":
        return <><path d="M12 20h9" /><path d="M16.5 3.5a2.121 2.121 0 0 1 3 3L7 19l-4 1 1-4L13.5 6.5a2.121 2.121 0 0 1 3-3z" /></>;
      case "aide":
        return <><circle cx="12" cy="12" r="10" /><path d="M9.09 9a3 3 0 0 1 5.83 1c0 2-3 3-3 3" /><path d="M12 17h.01" /></>;
      case "documentation":
        return <><path d="M14 2H6a2 2 0 0 0-2 2v16a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V8z" /><polyline points="14 2 14 8 20 8" /><line x1="16" y1="13" x2="8" y2="13" /><line x1="16" y1="17" x2="8" y2="17" /><polyline points="10 9 9 9 8 9" /></>;
      case "support":
        return <><path d="M21 11.5a8.38 8.38 0 0 1-.9 3.8 8.5 8.5 0 0 1-7.6 4.7 8.38 8.38 0 0 1-3.8-.9L3 21l1.9-5.7a8.38 8.38 0 0 1-.9-3.8 8.5 8.5 0 0 1 4.7-7.6 8.38 8.38 0 0 1 3.8-.9h.5a8.48 8.48 0 0 1 8 8v.5z" /></>;
      case "chevron-bas":
        return <><polyline points="6 9 12 15 18 9" /></>;
      case "chevron-haut":
        return <><polyline points="18 15 12 9 6 15" /></>;
      case "x":
        return <><line x1="18" y1="6" x2="6" y2="18" /><line x1="6" y1="6" x2="18" y2="18" /></>;
      case "loupe":
        return <><circle cx="11" cy="11" r="8" /><line x1="21" y1="21" x2="16.65" y2="16.65" /></>;
      case "cloche":
        return <><path d="M18 8A6 6 0 0 0 6 8c0 7-3 9-3 9h18s-3-2-3-9" /><path d="M13.73 21a2 2 0 0 1-3.46 0" /></>;
      case "plus":
        return <><line x1="12" y1="5" x2="12" y2="19" /><line x1="5" y1="12" x2="19" y2="12" /></>;
      case "actualiser":
        return <><polyline points="23 4 23 10 17 10" /><path d="M20.49 15a9 9 0 1 1-2.12-9.36L23 10" /></>;
      case "theme":
        return <><circle cx="12" cy="12" r="5" /><line x1="12" y1="1" x2="12" y2="3" /><line x1="12" y1="21" x2="12" y2="23" /><line x1="4.22" y1="4.22" x2="5.64" y2="5.64" /><line x1="18.36" y1="18.36" x2="19.78" y2="19.78" /><line x1="1" y1="12" x2="3" y2="12" /><line x1="21" y1="12" x2="23" y2="12" /><line x1="4.22" y1="19.78" x2="5.64" y2="18.36" /><line x1="18.36" y1="5.64" x2="19.78" y2="4.22" /></>;
      case "deconnexion":
        return <><path d="M9 21H5a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2h4" /><polyline points="16 17 21 12 16 7" /><line x1="21" y1="12" x2="9" y2="12" /></>;
      case "coche":
        return <><polyline points="20 6 9 17 4 12" /></>;
      case "menu":
        return <><line x1="3" y1="12" x2="21" y2="12" /><line x1="3" y1="6" x2="21" y2="6" /><line x1="3" y1="18" x2="21" y2="18" /></>;
      case "utilisateur":
        return <><path d="M20 21v-2a4 4 0 0 0-4-4H8a4 4 0 0 0-4 4v2" /><circle cx="12" cy="7" r="4" /></>;
      case "message":
        return <><path d="M21 15a2 2 0 0 1-2 2H7l-4 4V5a2 2 0 0 1 2-2h14a2 2 0 0 1 2 2z" /><path d="M8 10h8M8 14h5" /></>;
      case "commande":
        return <><path d="M6 2L3 6v14a2 2 0 0 0 2 2h14a2 2 0 0 0 2-2V6l-3-4z" /><path d="M3 6h18M16 10H8M16 14H8" /></>;
      case "carte":
        return <><rect x="3" y="4" width="18" height="16" rx="2" /><path d="M3 9h18M9 9v11" /></>;
      case "oeil":
        return <><path d="M1 12s4-8 11-8 11 8 11 8-4 8-11 8-11-8-11-8z" /><circle cx="12" cy="12" r="3" /></>;
      case "modifier":
        return <><path d="M11 4H4a2 2 0 0 0-2 2v14a2 2 0 0 0 2 2h14a2 2 0 0 0 2-2v-7" /><path d="M18.5 2.5a2.121 2.121 0 0 1 3 3L12 15l-4 1 1-4 9.5-9.5z" /></>;
      case "telecharger":
        return <><path d="M21 15v4a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2v-4" /><polyline points="7 10 12 15 17 10" /><line x1="12" y1="15" x2="12" y2="3" /></>;
      case "imprimer":
        return <><polyline points="6 9 6 2 18 2 18 9" /><path d="M6 18H4a2 2 0 0 1-2-2v-5a2 2 0 0 1 2-2h16a2 2 0 0 1 2 2v5a2 2 0 0 1-2 2h-2" /><rect x="6" y="14" width="12" height="8" /></>;
      case "corbeille":
        return <><polyline points="3 6 5 6 21 6" /><path d="M19 6v14a2 2 0 0 1-2 2H7a2 2 0 0 1-2-2V6m3 0V4a2 2 0 0 1 2-2h4a2 2 0 0 1 2 2v2" /></>;
      case "carte-credit":
        return <><rect x="1" y="4" width="22" height="16" rx="2" /><line x1="1" y1="10" x2="23" y2="10" /></>;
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

/* --------------------------------------------------------------------------
   Icônes nommées pour usage direct dans les composants de layout
   -------------------------------------------------------------------------- */

export function IconeMaison(props: React.SVGProps<SVGSVGElement>) {
  return <IconeConsole nom="maison" {...props} />;
}

export function IconeTableau(props: React.SVGProps<SVGSVGElement>) {
  return <IconeConsole nom="tableau" {...props} />;
}

export function IconeUtilisateurs(props: React.SVGProps<SVGSVGElement>) {
  return <IconeConsole nom="utilisateurs" {...props} />;
}

export function IconeEtoile(props: React.SVGProps<SVGSVGElement>) {
  return <IconeConsole nom="etoile" {...props} />;
}

export function IconeFacture(props: React.SVGProps<SVGSVGElement>) {
  return <IconeConsole nom="facture" {...props} />;
}

export function IconeBouclier(props: React.SVGProps<SVGSVGElement>) {
  return <IconeConsole nom="bouclier" {...props} />;
}

export function IconeCode(props: React.SVGProps<SVGSVGElement>) {
  return <IconeConsole nom="code" {...props} />;
}

export function IconeParametres(props: React.SVGProps<SVGSVGElement>) {
  return <IconeConsole nom="parametres" {...props} />;
}

export function IconeCle(props: React.SVGProps<SVGSVGElement>) {
  return <IconeConsole nom="cle" {...props} />;
}

export function IconeAide(props: React.SVGProps<SVGSVGElement>) {
  return <IconeConsole nom="aide" {...props} />;
}

export function IconeDocumentation(props: React.SVGProps<SVGSVGElement>) {
  return <IconeConsole nom="documentation" {...props} />;
}

export function IconeSupport(props: React.SVGProps<SVGSVGElement>) {
  return <IconeConsole nom="support" {...props} />;
}

export function IconeChevronBas(props: React.SVGProps<SVGSVGElement>) {
  return <IconeConsole nom="chevron-bas" {...props} />;
}

export function IconeChevronHaut(props: React.SVGProps<SVGSVGElement>) {
  return <IconeConsole nom="chevron-haut" {...props} />;
}

export function IconeX(props: React.SVGProps<SVGSVGElement>) {
  return <IconeConsole nom="x" {...props} />;
}

export function IconeLoupe(props: React.SVGProps<SVGSVGElement>) {
  return <IconeConsole nom="loupe" {...props} />;
}

export function IconeCloche(props: React.SVGProps<SVGSVGElement>) {
  return <IconeConsole nom="cloche" {...props} />;
}

export function IconePlus(props: React.SVGProps<SVGSVGElement>) {
  return <IconeConsole nom="plus" {...props} />;
}

export function IconeActualiser(props: React.SVGProps<SVGSVGElement>) {
  return <IconeConsole nom="actualiser" {...props} />;
}

export function IconeTheme(props: React.SVGProps<SVGSVGElement>) {
  return <IconeConsole nom="theme" {...props} />;
}

export function IconeDeconnexion(props: React.SVGProps<SVGSVGElement>) {
  return <IconeConsole nom="deconnexion" {...props} />;
}

export function IconeCoche(props: React.SVGProps<SVGSVGElement>) {
  return <IconeConsole nom="coche" {...props} />;
}

export function IconeAlerte(props: React.SVGProps<SVGSVGElement>) {
  return <IconeConsole nom="alerte" {...props} />;
}

export function IconeHorloge(props: React.SVGProps<SVGSVGElement>) {
  return <IconeConsole nom="horloge" {...props} />;
}

export function IconeEclair(props: React.SVGProps<SVGSVGElement>) {
  return <IconeConsole nom="eclair" {...props} />;
}

export function IconeArchive(props: React.SVGProps<SVGSVGElement>) {
  return <IconeConsole nom="archive" {...props} />;
}

export function IconeInfo(props: React.SVGProps<SVGSVGElement>) {
  return <IconeConsole nom="aide" {...props} />;
}

export function IconeMenu(props: React.SVGProps<SVGSVGElement>) {
  return <IconeConsole nom="menu" {...props} />;
}

export function IconeUtilisateur(props: React.SVGProps<SVGSVGElement>) {
  return <IconeConsole nom="utilisateur" {...props} />;
}

export function IconeActivite(props: React.SVGProps<SVGSVGElement>) {
  return <IconeConsole nom="activite" {...props} />;
}

export function IconeMessage(props: React.SVGProps<SVGSVGElement>) {
  return <IconeConsole nom="message" {...props} />;
}

export function IconeCommande(props: React.SVGProps<SVGSVGElement>) {
  return <IconeConsole nom="commande" {...props} />;
}

export function IconeCarte(props: React.SVGProps<SVGSVGElement>) {
  return <IconeConsole nom="carte" {...props} />;
}

export function IconeOeil(props: React.SVGProps<SVGSVGElement>) {
  return <IconeConsole nom="oeil" {...props} />;
}

export function IconeModifier(props: React.SVGProps<SVGSVGElement>) {
  return <IconeConsole nom="modifier" {...props} />;
}

export function IconeTelecharger(props: React.SVGProps<SVGSVGElement>) {
  return <IconeConsole nom="telecharger" {...props} />;
}

export function IconeImprimer(props: React.SVGProps<SVGSVGElement>) {
  return <IconeConsole nom="imprimer" {...props} />;
}

export function IconeCorbeille(props: React.SVGProps<SVGSVGElement>) {
  return <IconeConsole nom="corbeille" {...props} />;
}

export function IconeCarteCredit(props: React.SVGProps<SVGSVGElement>) {
  return <IconeConsole nom="carte-credit" {...props} />;
}

