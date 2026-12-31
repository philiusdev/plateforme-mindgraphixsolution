"use client";

import { Carte, KpiCarte, DonneeCarte } from "@/components/ui/v2/carte";
import { Badge, BadgeAvecPoint } from "@/components/ui/v2/badge";
import { Avatar } from "@/components/ui/v2/avatar";
import { Bouton } from "@/components/ui/v2/bouton";
import { IconeChevronBas, IconeX } from "@/components/admin/console-ui";
import styles from "./card-grid.module.css";

export interface DataCardProps {
  /** Identifiant unique */
  id: string;
  /** Titre principal */
  titre: string;
  /** Sous-titre */
  sousTitre?: string;
  /** Avatar (image ou initiales) */
  avatar?: {
    src?: string;
    alt?: string;
    initiales?: string;
    taille?: "small" | "default" | "large";
  };
  /** Badges d'état */
  badges?: Array<{
    label: string;
    ton?: "neutre" | "vert" | "orange" | "rouge" | "bleu";
    avecPoint?: boolean;
  }>;
  /** Métadonnées (clé-valeur) */
  metadonnees?: Array<{
    label: string;
    valeur: React.ReactNode;
    type?: "texte" | "nombre" | "date" | "lien";
  }>;
  /** Actions principales */
  actions?: React.ReactNode;
  /** Action au clic sur la carte entière */
  surClic?: () => void;
  /** État sélectionné */
  selectionne?: boolean;
  /** Contenu additionnel (pied de carte) */
  pied?: React.ReactNode;
  /** Classe CSS additionnelle */
  className?: string;
}

export function DataCard({
  id,
  titre,
  sousTitre,
  avatar,
  badges = [],
  metadonnees = [],
  actions,
  surClic,
  selectionne = false,
  pied,
  className,
}: DataCardProps) {
  return (
    <article
      className={`${styles.dataCard}${surClic ? ` ${styles.clickable}` : ""}${selectionne ? ` ${styles.selected}` : ""}${className ? ` ${className}` : ""}`}
      onClick={surClic}
      role={surClic ? "button" : "article"}
      tabIndex={surClic ? 0 : undefined}
      onKeyDown={surClic ? (e) => { if (e.key === "Enter" || e.key === " ") { e.preventDefault(); surClic(); }} : undefined}
      data-id={id}
    >
      <div className={styles.cardHeader}>
        {avatar && (
          <Avatar
            src={avatar.src}
            nom={avatar.initiales}
            alt={avatar.alt || titre}
            taille={avatar.taille || "default"}
            className={styles.cardAvatar}
          />
        )}
        <div className={styles.cardTitleBlock}>
          <h3 className={styles.cardTitle}>{titre}</h3>
          {sousTitre && <p className={styles.cardSubtitle}>{sousTitre}</p>}
        </div>
        {badges.length > 0 && (
          <div className={styles.cardBadges} role="group" aria-label="Statuts">
            {badges.map((badge, index) => (
              badge.avecPoint ? (
                <BadgeAvecPoint
                  key={index}
                  ton={badge.ton}
                  taille="small"
                  actif
                >
                  {badge.label}
                </BadgeAvecPoint>
              ) : (
                <Badge key={index} ton={badge.ton} taille="small">
                  {badge.label}
                </Badge>
              )
            ))}
          </div>
        )}
      </div>

      {metadonnees.length > 0 && (
        <dl className={styles.cardMetadata}>
          {metadonnees.map((meta, index) => (
            <div key={index} className={styles.metaItem}>
              <dt className={styles.metaLabel}>{meta.label}</dt>
              <dd className={`${styles.metaValue} ${meta.type ? styles[`meta${meta.type.charAt(0).toUpperCase() + meta.type.slice(1)}`] : ""}`}>
                {meta.valeur}
              </dd>
            </div>
          ))}
        </dl>
      )}

      {(actions || pied) && (
        <div className={styles.cardFooter}>
          {pied && <div className={styles.cardPied}>{pied}</div>}
          {actions && <div className={styles.cardActions}>{actions}</div>}
        </div>
      )}
    </article>
  );
}

export interface CardGridProps {
  children: React.ReactNode;
  /** Largeur minimale des cartes */
  minLargeur?: number;
  /** Gap entre les cartes */
  gap?: number;
  /** Nombre de colonnes max (si pas auto-fit) */
  colonnesMax?: number;
}

export function CardGrid({
  children,
  minLargeur = 280,
  gap = 16,
  colonnesMax,
}: CardGridProps) {
  const style: React.CSSProperties & Record<string, string | number> = {
    '--card-min-width': `${minLargeur}px`,
    '--card-gap': `${gap}px`,
  };
  if (colonnesMax) {
    style['--card-max-cols'] = colonnesMax;
  }
  return (
    <div
      className={styles.cardGrid}
      style={style}
    >
      {children}
    </div>
  );
}

/** Carte compacte pour listes denses */
export interface CompactCardProps {
  id: string;
  titre: string;
  description?: string;
  badge?: { label: string; ton?: "neutre" | "vert" | "orange" | "rouge" | "bleu" };
  metadonnee?: { label: string; valeur: string };
  surClic?: () => void;
  actionSecondaire?: {
    label: string;
    onClick: (e: React.MouseEvent) => void;
  };
}

export function CompactCard({
  id,
  titre,
  description,
  badge,
  metadonnee,
  surClic,
  actionSecondaire,
}: CompactCardProps) {
  return (
    <article
      className={`${styles.compactCard}${surClic ? ` ${styles.clickable}` : ""}`}
      onClick={surClic}
      role={surClic ? "button" : "article"}
      tabIndex={surClic ? 0 : undefined}
      onKeyDown={surClic ? (e) => { if (e.key === "Enter" || e.key === " ") { e.preventDefault(); surClic(); }} : undefined}
      data-id={id}
    >
      <div className={styles.compactContent}>
        <div className={styles.compactMain}>
          <h4 className={styles.compactTitle}>{titre}</h4>
          {description && <p className={styles.compactDescription}>{description}</p>}
        </div>
        <div className={styles.compactMeta}>
          {badge && <Badge ton={badge.ton} taille="small">{badge.label}</Badge>}
          {metadonnee && (
            <span className={styles.compactMetaItem}>
              <span className={styles.compactMetaLabel}>{metadonnee.label}</span>
              <span className={styles.compactMetaValue}>{metadonnee.valeur}</span>
            </span>
          )}
          {actionSecondaire && (
            <Bouton
              variante="ghost"
              taille="small"
              onClick={actionSecondaire.onClick}
              aria-label={actionSecondaire.label}
            >
              <IconeChevronBas />
            </Bouton>
          )}
        </div>
      </div>
    </article>
  );
}