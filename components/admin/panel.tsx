"use client";

import { SectionHeader, SectionHeaderProps } from "./section-header";
import styles from "./panel.module.css";

export interface PanelProps {
  /** Identifiant unique (pour l'ancrage et l'accessibilité) */
  id?: string;
  /** Props du header de section (titre, description, actions, etc.) */
  header?: SectionHeaderProps;
  /** Contenu du panneau */
  children: React.ReactNode;
  /** Masquer le header */
  sansHeader?: boolean;
  /** Supprimer le padding interne */
  sansPadding?: boolean;
  /** Classe CSS additionnelle */
  className?: string;
  /** Variante visuelle */
  variant?: "default" | "elevated" | "outlined";
}

export function Panel({
  id,
  header,
  children,
  sansHeader = false,
  sansPadding = false,
  className,
  variant = "default",
}: PanelProps) {
  const variantClass = variant !== "default" ? ` ${styles[variant]}` : "";
  const paddingClass = sansPadding ? ` ${styles.sansPadding}` : "";

  return (
    <section
      id={id}
      className={`${styles.panel}${variantClass}${paddingClass}${className ? ` ${className}` : ""}`}
      aria-labelledby={header?.titre ? `${id}-title` : undefined}
    >
      {!sansHeader && header ? (
        <SectionHeader
          {...header}
          id={`${id}-title`}
        />
      ) : null}
      <div className={styles.panelBody}>
        {children}
      </div>
    </section>
  );
}