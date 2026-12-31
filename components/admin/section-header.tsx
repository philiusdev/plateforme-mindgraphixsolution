"use client";

import { Bouton } from "@/components/ui/v2/bouton";
import { IconePlus, IconeActualiser, IconeChevronBas, IconeLoupe } from "@/components/admin/console-ui";
import styles from "./section-header.module.css";

export interface SectionHeaderProps {
  /** Étiquette de catégorie (ex: "Sites", "Facturation") */
  categorie?: string;
  /** Titre principal de la section */
  titre: string;
  /** Compteur affiché à côté du titre */
  compteur?: number | string;
  /** Description ou texte d'aide */
  description?: React.ReactNode;
  /** Actions principales (boutons) */
  actions?: React.ReactNode;
  /** Recherche intégrée */
  recherche?: {
    valeur: string;
    surChangement: (valeur: string) => void;
    placeholder?: string;
  };
  /** Filtres rapides (boutons à bascule ou composants personnalisés) */
  filtresRapides?: React.ReactNode;
  /** Identifiant pour l'ancrage */
  id?: string;
}

export function SectionHeader({
  categorie,
  titre,
  compteur,
  description,
  actions,
  recherche,
  filtresRapides,
  id,
}: SectionHeaderProps) {
  return (
    <header className={styles.sectionHeader} id={id}>
      <div className={styles.sectionTitleBlock}>
        {categorie && <span className={styles.eyebrow}>{categorie}</span>}
        <h2 className={styles.sectionTitle}>
          {titre}
          {compteur !== undefined && (
            <span className={styles.counter} aria-label={`${compteur} éléments`}>
              {compteur}
            </span>
          )}
        </h2>
        {description && <p className={styles.sectionDescription}>{description}</p>}
      </div>

      <div className={styles.sectionActions}>
        {recherche && (
          <div className={styles.searchWrapper}>
            <span className={styles.searchIcon} aria-hidden="true">
              <IconeLoupe />
            </span>
            <input
              type="search"
              className={styles.searchInput}
              value={recherche.valeur}
              onChange={(e) => recherche.surChangement(e.target.value)}
              placeholder={recherche.placeholder || "Rechercher…"}
              aria-label="Rechercher"
            />
          </div>
        )}

        {filtresRapides && (
          <div className={styles.quickFilters} role="group" aria-label="Filtres rapides">
            {Array.isArray(filtresRapides)
              ? filtresRapides.map((filtre) => (
                  <Bouton
                    key={filtre.id}
                    variante={filtre.actif ? "primary" : "secondary"}
                    taille="small"
                    onClick={filtre.surClic}
                    aria-pressed={filtre.actif}
                  >
                    {filtre.label}
                  </Bouton>
                ))
              : filtresRapides}
          </div>
        )}

        {actions && <div className={styles.customActions}>{actions}</div>}
      </div>
    </header>
  );
}