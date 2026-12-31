"use client";

import styles from "./kpi-grid.module.css";

export type TonKpi = "bleu" | "vert" | "orange" | "rouge" | "neutre";

const TON_CLASSES: Record<TonKpi, string> = {
  bleu: styles.kpiIconeBleu,
  vert: styles.kpiIconeVert,
  orange: styles.kpiIconeOrange,
  rouge: styles.kpiIconeRouge,
  neutre: styles.kpiIconeNeutre,
};

export interface KpiCardProps {
  /** Icône à afficher (composant React ou nom de l'icône console pour compat) */
  icone?: React.ReactNode | string;
  /** Ton de couleur de l'icône */
  ton?: TonKpi;
  /** Libellé du KPI */
  libelle: string;
  /** Valeur principale (peut être un nombre, string, ou composant) */
  valeur: React.ReactNode;
  /** Note explicative optionnelle */
  note?: React.ReactNode;
  /** Si true, la note reste visible sur mobile (pour les valeurs manquantes) */
  notePrioritaire?: boolean;
  /** Action optionnelle au clic */
  onClick?: () => void;
  /** État de chargement */
  chargement?: boolean;
}

export function KpiCard({
  icone,
  ton = "neutre",
  libelle,
  valeur,
  note,
  notePrioritaire = false,
  onClick,
  chargement = false,
}: KpiCardProps) {
  const notePrioritaireEffective = notePrioritaire || valeur === "—" || valeur === "–";

  return (
    <article
      className={`${styles.kpiCard}${onClick ? ` ${styles.clickable}` : ""}${chargement ? ` ${styles.loading}` : ""}`}
      onClick={onClick}
      role={onClick ? "button" : undefined}
      tabIndex={onClick ? 0 : undefined}
      onKeyDown={onClick ? (e) => { if (e.key === "Enter" || e.key === " ") { e.preventDefault(); onClick(); }} : undefined}
      aria-busy={chargement}
    >
      {icone && (
        <span className={`${styles.kpiIcone} ${TON_CLASSES[ton]}`} aria-hidden="true">
          {typeof icone === "string" ? (
            // On utilise l'icône via le système d'icônes de console-ui
            // Pour l'instant on met un placeholder, à remplacer par l'import dynamique
            <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.7" strokeLinecap="round" strokeLinejoin="round">
              <circle cx="12" cy="12" r="9" />
            </svg>
          ) : (
            icone
          )}
        </span>
      )}
      <div className={styles.kpiContent}>
        <span className={styles.kpiLabel}>{libelle}</span>
        {chargement ? (
          <div className={styles.kpiSkeleton} aria-hidden="true">
            <div className={styles.skeletonValue} />
            {note && <div className={styles.skeletonNote} />}
          </div>
        ) : (
          <>
            <strong className={styles.kpiValue}>{valeur}</strong>
            {note && (
              <span
                className={styles.kpiNote}
                data-note-prioritaire={notePrioritaireEffective ? "true" : "false"}
              >
                {note}
              </span>
            )}
          </>
        )}
      </div>
    </article>
  );
}

export interface KpiGridProps {
  children: React.ReactNode;
  /** Utiliser la grille auto-fit (dense) au lieu de la grille fixe */
  auto?: boolean;
  /** Nombre de colonnes (si pas auto) */
  colonnes?: 1 | 2 | 3 | 4;
}

export function KpiGrid({ children, auto = false, colonnes = 4 }: KpiGridProps) {
  return (
    <div className={`${styles.kpiGrid}${auto ? ` ${styles.auto}` : ""}`} style={{ "--kpi-cols": colonnes } as React.CSSProperties}>
      {children}
    </div>
  );
}