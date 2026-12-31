"use client";

import { TableauDonnees, ColonneTableau, OptionsCarteMobile, type TonCellule } from "@/components/ui/v2/tableau";
import { Bouton } from "@/components/ui/v2/bouton";
import { ChampSelect } from "@/components/ui/v2/champ";
import { IconeActualiser, IconeChevronBas, IconeLoupe, IconePlus } from "@/components/admin/console-ui";
import styles from "./data-table.module.css";

export interface DataTableToolbarProps {
  /** Titre de la toolbar */
  titre?: string;
  /** Bouton d'action principal */
  actionPrincipale?: {
    label: string;
    onClick: () => void;
    icone?: React.ReactNode;
    chargement?: boolean;
  };
  /** Recherche */
  recherche?: {
    valeur: string;
    surChangement: (valeur: string) => void;
    placeholder?: string;
  };
  /** Filtres (select, etc.) */
  filtres?: React.ReactNode;
  /** Nombre total d'éléments */
  total?: number;
  /** Pagination */
  pagination?: {
    page: number;
    totalPages: number;
    surChangementPage: (page: number) => void;
    taille?: number;
    surChangementTaille?: (taille: number) => void;
    taillesDisponibles?: number[];
  };
  /** Bouton actualiser */
  surActualiser?: () => void;
  actualisationEnCours?: boolean;
}

export function DataTableToolbar({
  titre,
  actionPrincipale,
  recherche,
  filtres,
  total,
  pagination,
  surActualiser,
  actualisationEnCours = false,
}: DataTableToolbarProps) {
  return (
    <div className={styles.toolbar}>
      <div className={styles.toolbarStart}>
        {titre && <h3 className={styles.toolbarTitle}>{titre}</h3>}
        {total !== undefined && (
          <span className={styles.toolbarCount} aria-label={`${total} éléments au total`}>
            {total} élément{total > 1 ? "s" : ""}
          </span>
        )}
      </div>

      <div className={styles.toolbarCenter}>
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
              aria-label="Rechercher dans le tableau"
            />
          </div>
        )}
      </div>

      <div className={styles.toolbarEnd}>
        {filtres && <div className={styles.toolbarFilters}>{filtres}</div>}
        {surActualiser && (
          <Bouton
            variante="ghost"
            taille="small"
            onClick={surActualiser}
            disabled={actualisationEnCours}
            aria-label="Actualiser les données"
            aria-busy={actualisationEnCours}
          >
            <IconeActualiser className={`${styles.refreshIcon}${actualisationEnCours ? ` ${styles.spinning}` : ""}`} />
          </Bouton>
        )}
        {actionPrincipale && (
          <Bouton
            onClick={actionPrincipale.onClick}
            disabled={actionPrincipale.chargement}
            aria-busy={actionPrincipale.chargement}
            icone={actionPrincipale.icone || <IconePlus />}
          >
            {actionPrincipale.label}
          </Bouton>
        )}
      </div>

      {pagination && (
        <div className={styles.pagination} role="navigation" aria-label="Pagination">
          <span className={styles.paginationInfo}>
            Page {pagination.page} sur {pagination.totalPages}
          </span>
          <div className={styles.paginationControls}>
            <Bouton
              variante="ghost"
              taille="small"
              onClick={() => pagination.surChangementPage(pagination.page - 1)}
              disabled={pagination.page <= 1}
              aria-label="Page précédente"
            >
              <IconeChevronBas style={{ transform: "rotate(-90deg)" }} />
            </Bouton>
            <Bouton
              variante="ghost"
              taille="small"
              onClick={() => pagination.surChangementPage(pagination.page + 1)}
              disabled={pagination.page >= pagination.totalPages}
              aria-label="Page suivante"
            >
              <IconeChevronBas />
            </Bouton>
            {pagination.surChangementTaille && pagination.taillesDisponibles && (
              <ChampSelect
                libelle="Éléments par page"
                defaultValue={String(pagination.taille)}
                onChange={(e) => pagination.surChangementTaille!(Number(e.target.value))}
                taille="small"
                className={styles.pageSizeSelect}
              >
                {pagination.taillesDisponibles.map((t) => (
                  <option key={t} value={String(t)}>
                    {t} par page
                  </option>
                ))}
              </ChampSelect>
            )}
          </div>
        </div>
      )}
    </div>
  );
}

export interface DataTableProps<T> {
  /** Colonnes du tableau */
  colonnes: ColonneTableau<T>[];
  /** Données à afficher */
  donnees: T[];
  /** Clé unique par ligne */
  getCle: (item: T) => string;
  /** Ligne cliquable */
  surClicLigne?: (item: T) => void;
  /** Configuration carte mobile */
  carteMobile?: OptionsCarteMobile<T>;
  /** État de chargement */
  chargement?: boolean;
  /** Message si aucune donnée */
  etatVide?: {
    titre: string;
    description?: string;
    action?: {
      label: string;
      onClick: () => void;
    };
  };
  /** Toolbar */
  toolbar?: DataTableToolbarProps;
  /** Densité */
  densite?: "confort" | "compact" | "spacieux";
  /** Tri par défaut */
  triDefaut?: { colonne: string; direction: "asc" | "desc" };
  /** Sur changement de tri */
  surTri?: (colonne: string, direction: "asc" | "desc") => void;
  /** Classe CSS additionnelle */
  className?: string;
}

function mapDensite(densite: "confort" | "compact" | "spacieux"): "confortable" | "compact" | "spacieux" {
  if (densite === "confort") return "confortable";
  return densite;
}

export function DataTable<T>({
  colonnes,
  donnees,
  getCle,
  surClicLigne,
  carteMobile,
  chargement = false,
  etatVide,
  toolbar,
  densite = "confort",
  triDefaut,
  surTri,
  className,
}: DataTableProps<T>) {
  // Adapter les colonnes pour le tri si surTri est fourni
  const colonnesAvecTri = surTri
    ? colonnes.map((colonne) => ({
        ...colonne,
        triable: true,
        triActif: triDefaut?.colonne === colonne.cle,
        sensTri: triDefaut?.direction,
        onTri: () => surTri(colonne.cle, triDefaut?.colonne === colonne.cle && triDefaut.direction === "asc" ? "desc" : "asc"),
      }))
    : colonnes;

  return (
    <div className={`${styles.dataTable}${className ? ` ${className}` : ""}`} data-densite={densite}>
      {toolbar && <DataTableToolbar {...toolbar} />}
      <TableauDonnees
        colonnes={colonnesAvecTri}
        lignes={donnees}
        cleLigne={getCle}
        surClicLigne={surClicLigne}
        vide={etatVide ? (
          <div className="ui-etat-vide">
            <p className="ui-etat-vide-titre">{etatVide.titre}</p>
            {etatVide.description && <p className="ui-etat-vide-description">{etatVide.description}</p>}
            {etatVide.action && (
              <Bouton onClick={etatVide.action.onClick} taille="small">
                {etatVide.action.label}
              </Bouton>
            )}
          </div>
        ) : undefined}
        carteMobile={carteMobile}
        densite={mapDensite(densite)}
      />
    </div>
  );
}