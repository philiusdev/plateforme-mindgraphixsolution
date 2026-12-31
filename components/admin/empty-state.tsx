"use client";

import { Bouton } from "@/components/ui/v2/bouton";
import { IconePlus, IconeLoupe, IconeActualiser, IconeAlerte, IconeCoche, IconeX } from "@/components/admin/console-ui";
import styles from "./empty-state.module.css";

export type EmptyStateVariant = "default" | "search" | "error" | "success" | "loading" | "permission";

const VARIANT_ICONS: Record<EmptyStateVariant, React.ReactNode> = {
  default: <IconeLoupe className={styles.emptyIcon} />,
  search: <IconeLoupe className={styles.emptyIcon} />,
  error: <IconeAlerte className={`${styles.emptyIcon} ${styles.iconError}`} />,
  success: <IconeCoche className={`${styles.emptyIcon} ${styles.iconSuccess}`} />,
  loading: <IconeActualiser className={`${styles.emptyIcon} ${styles.iconLoading}`} />,
  permission: <IconeX className={`${styles.emptyIcon} ${styles.iconPermission}`} />,
};

const VARIANT_TITLES: Record<EmptyStateVariant, string> = {
  default: "Aucun résultat",
  search: "Aucun résultat pour cette recherche",
  error: "Une erreur est survenue",
  success: "Opération terminée",
  loading: "Chargement en cours…",
  permission: "Accès non autorisé",
};

const VARIANT_DESCRIPTIONS: Record<EmptyStateVariant, string> = {
  default: "Il n'y a rien à afficher pour le moment.",
  search: "Essayez de modifier vos termes de recherche ou vos filtres.",
  error: "Impossible de charger les données. Veuillez réessayer.",
  success: "Tout s'est bien passé. Les données seront mises à jour automatiquement.",
  loading: "Patientez pendant que nous récupérons les données.",
  permission: "Vous n'avez pas les permissions nécessaires pour voir ce contenu.",
};

export interface EmptyStateProps {
  /** Variante visuelle */
  variant?: EmptyStateVariant;
  /** Titre personnalisé (remplace le titre par défaut) */
  titre?: string;
  /** Description personnalisée */
  description?: string;
  /** Icône personnalisée (remplace l'icône par défaut) */
  icone?: React.ReactNode;
  /** Action principale */
  actionPrincipale?: {
    label: string;
    onClick: () => void;
    icone?: React.ReactNode;
    variante?: "primary" | "secondary" | "ghost";
  };
  /** Action secondaire */
  actionSecondaire?: {
    label: string;
    onClick: () => void;
  };
  /** Taille du conteneur */
  taille?: "sm" | "md" | "lg" | "full";
  /** Classe CSS additionnelle */
  className?: string;
  /** Illustration SVG personnalisée (pour états complexes) */
  illustration?: React.ReactNode;
}

export function EmptyState({
  variant = "default",
  titre,
  description,
  icone,
  actionPrincipale,
  actionSecondaire,
  taille = "md",
  className,
  illustration,
}: EmptyStateProps) {
  const titreFinal = titre ?? VARIANT_TITLES[variant];
  const descriptionFinale = description ?? VARIANT_DESCRIPTIONS[variant];
  const iconeFinale = icone ?? (illustration ? null : VARIANT_ICONS[variant]);

  return (
    <div
      className={`${styles.emptyState} ${styles[taille]}${className ? ` ${className}` : ""}`}
      role="status"
      aria-live="polite"
    >
      {illustration ? (
        <div className={styles.illustrationWrapper} aria-hidden="true">
          {illustration}
        </div>
      ) : (
        <div className={styles.iconWrapper} aria-hidden="true">
          {iconeFinale}
        </div>
      )}
      <div className={styles.content}>
        <h3 className={styles.title}>{titreFinal}</h3>
        <p className={styles.description}>{descriptionFinale}</p>
        {(actionPrincipale || actionSecondaire) && (
          <div className={styles.actions}>
            {actionPrincipale && (
              <Bouton
                variante={actionPrincipale.variante || "primary"}
                onClick={actionPrincipale.onClick}
                icone={actionPrincipale.icone}
              >
                {actionPrincipale.label}
              </Bouton>
            )}
            {actionSecondaire && (
              <Bouton
                variante="ghost"
                onClick={actionSecondaire.onClick}
              >
                {actionSecondaire.label}
              </Bouton>
            )}
          </div>
        )}
      </div>
    </div>
  );
}

/** États vides spécialisés pour cas courants */
export function EmptyStateAucunSite({ surCreer }: { surCreer?: () => void }) {
  return (
    <EmptyState
      variant="default"
      titre="Aucun site"
      description="Commencez par créer votre premier site pour gérer son déploiement, sa facturation et son suivi."
      actionPrincipale={surCreer ? {
        label: "Créer un site",
        onClick: surCreer,
        icone: <IconePlus />,
      } : undefined}
      taille="lg"
      illustration={
        <svg viewBox="0 0 120 120" fill="none" stroke="currentColor" strokeWidth="1.5" className={styles.customIllustration} aria-hidden="true">
          <rect x="10" y="20" width="100" height="80" rx="8" stroke="currentColor" strokeWidth="1.5" opacity="0.3" />
          <path d="M30 50h60M30 65h40M30 80h20" stroke="currentColor" strokeWidth="1.5" opacity="0.5" strokeLinecap="round" />
          <circle cx="60" cy="60" r="20" stroke="currentColor" strokeWidth="1.5" opacity="0.3" />
          <path d="M52 60l6 6 12-12" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" />
        </svg>
      }
    />
  );
}

export function EmptyStateAucunClient({ surCreer }: { surCreer?: () => void }) {
  return (
    <EmptyState
      variant="default"
      titre="Aucun client"
      description="Aucun espace client n'a été créé. Les clients apparaissent automatiquement lorsqu'ils s'inscrivent ou passent commande."
      actionPrincipale={surCreer ? {
        label: "Créer un espace client",
        onClick: surCreer,
        icone: <IconePlus />,
      } : undefined}
      taille="lg"
      illustration={
        <svg viewBox="0 0 120 120" fill="none" stroke="currentColor" strokeWidth="1.5" className={styles.customIllustration} aria-hidden="true">
          <circle cx="60" cy="40" r="20" stroke="currentColor" strokeWidth="1.5" opacity="0.3" />
          <path d="M60 60c0-22 18-40 40-40" stroke="currentColor" strokeWidth="1.5" opacity="0.3" />
          <path d="M20 60c0 22 18 40 40 40" stroke="currentColor" strokeWidth="1.5" opacity="0.3" />
          <circle cx="60" cy="40" r="20" stroke="currentColor" strokeWidth="1.5" />
          <path d="M60 60c0-22 18-40 40-40" stroke="currentColor" strokeWidth="1.5" />
          <path d="M20 60c0 22 18 40 40 40" stroke="currentColor" strokeWidth="1.5" />
          <path d="M52 40l6 6 12-12" stroke="var(--console-succes)" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" />
        </svg>
      }
    />
  );
}

export function EmptyStateAucuneFacture({ surCreer }: { surCreer?: () => void }) {
  return (
    <EmptyState
      variant="default"
      titre="Aucune facture"
      description="Les factures apparaissent ici lorsqu'elles sont émises depuis les devis acceptés ou créées manuellement."
      actionPrincipale={surCreer ? {
        label: "Créer une facture",
        onClick: surCreer,
        icone: <IconePlus />,
      } : undefined}
      taille="lg"
      illustration={
        <svg viewBox="0 0 120 120" fill="none" stroke="currentColor" strokeWidth="1.5" className={styles.customIllustration} aria-hidden="true">
          <rect x="20" y="25" width="80" height="70" rx="6" stroke="currentColor" strokeWidth="1.5" opacity="0.3" />
          <path d="M30 45h60M30 60h45M30 75h30" stroke="currentColor" strokeWidth="1.5" opacity="0.5" strokeLinecap="round" />
          <rect x="20" y="25" width="80" height="70" rx="6" stroke="currentColor" strokeWidth="1.5" />
          <path d="M30 45h60M30 60h45M30 75h30" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" />
          <path d="M52 55l6 6 12-12" stroke="var(--console-succes)" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" />
        </svg>
      }
    />
  );
}

export function EmptyStateRecherche({ terme, surEffacerFiltres }: { terme?: string; surEffacerFiltres?: () => void }) {
  return (
    <EmptyState
      variant="search"
      titre={terme ? `Aucun résultat pour « ${terme} »` : "Aucun résultat"}
      description={terme
        ? "Essayez avec d'autres mots-clés ou effacez les filtres pour élargir la recherche."
        : "Aucun élément ne correspond à vos filtres actuels."}
      actionPrincipale={surEffacerFiltres ? {
        label: "Effacer les filtres",
        onClick: surEffacerFiltres,
        variante: "secondary",
      } : undefined}
      taille="md"
    />
  );
}

export function EmptyStateErreur({ message, surReessayer }: { message?: string; surReessayer?: () => void }) {
  return (
    <EmptyState
      variant="error"
      titre="Erreur de chargement"
      description={message || "Impossible de charger les données. Vérifiez votre connexion et réessayez."}
      actionPrincipale={surReessayer ? {
        label: "Réessayer",
        onClick: surReessayer,
        icone: <IconeActualiser />,
      } : undefined}
      taille="lg"
    />
  );
}

export function EmptyStateChargement({ message }: { message?: string }) {
  return (
    <EmptyState
      variant="loading"
      titre="Chargement…"
      description={message || "Patientez pendant que nous récupérons les données."}
      taille="md"
    />
  );
}