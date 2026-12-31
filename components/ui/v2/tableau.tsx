"use client";

import type { ReactElement, ReactNode } from "react";

import "./tokens.css";
import "./tableau.css";
import { Bouton } from "./bouton";
import { Badge } from "./badge";

export type TonCellule = "neutre" | "vert" | "orange" | "rouge" | "bleu";

export type AlignementCellule = "gauche" | "droite" | "centre";

export interface ColonneTableau<Ligne> {
  /** Clé unique de la colonne */
  cle: string;
  /** Titre affiché dans l'en-tête */
  titre: string;
  /** Fonction de rendu de la cellule */
  rendu: (ligne: Ligne) => ReactNode;
  /** Rend l'en-tête cliquable pour le tri */
  triable?: boolean;
  /** Indique si cette colonne est actuellement triée */
  triActif?: boolean;
  /** Sens du tri actif */
  sensTri?: "asc" | "desc";
  /** Callback de tri */
  onTri?: () => void;
  /** Alignement du contenu */
  aligne?: AlignementCellule;
  /** Largeur minimale */
  minWidth?: string;
  /** Ne pas afficher sur mobile */
  cacheSurMobile?: boolean;
}

export interface OptionsCarteMobile<Ligne> {
  /** Titre de la carte (principal) */
  titre: (ligne: Ligne) => ReactNode;
  /** Sous-titre */
  sousTitre?: (ligne: Ligne) => ReactNode;
  /** Colonnes à afficher dans la carte (par défaut : toutes sauf cachées) */
  colonnes?: string[];
  /** Nombre max de lignes affichées avant "Voir plus" */
  maxLignes?: number;
}

interface TableauDonneesProps<Ligne> {
  /** Colonnes du tableau */
  colonnes: ColonneTableau<Ligne>[];
  /** Lignes de données */
  lignes: Ligne[];
  /** Clé stable par ligne (pour React key) */
  cleLigne: (ligne: Ligne) => string;
  /** Résumé accessible (annonce le nombre de lignes) */
  resume?: string;
  /** Configuration du mode carte mobile */
  carteMobile?: OptionsCarteMobile<Ligne>;
  /** Forcer l'affichage en cartes à toutes largeurs */
  cartesToujours?: boolean;
  /** Densité d'affichage */
  densite?: "compact" | "confortable" | "spacieux";
  /** Contenu quand aucune ligne */
  vide?: ReactNode;
  /** Ligne cliquable (navigation) */
  surClicLigne?: (ligne: Ligne) => void;
  /** Classe CSS additionnelle */
  className?: string;
}

/**
 * Tableau de données générique avec tri, responsive (cartes mobile), densité.
 *
 * Accessibilité :
 * - caption pour résumé (visually-hidden)
 * - th scope="col", bouton de tri dans th
 * - aria-sort sur en-têtes triables
 * - role="status" pour annonce du nombre de lignes
 * - navigation clavier dans les lignes (si surClicLigne)
 */
export function TableauDonnees<Ligne>({
  colonnes,
  lignes,
  cleLigne,
  resume,
  carteMobile,
  cartesToujours = false,
  densite = "confortable",
  vide,
  surClicLigne,
  className,
}: TableauDonneesProps<Ligne>): ReactElement {
  const compte = lignes.length;
  const lignesAffichage = lignes;

  const classesPresentation = [
    "ui-tableau",
    carteMobile ? "ui-tableau--cartes-mobile" : null,
    cartesToujours ? "ui-tableau--cartes-toujours" : null,
    `ui-tableau--${densite}`,
    className,
  ].filter(Boolean).join(" ");

  const afficherTableau = !cartesToujours && (carteMobile === undefined || window.innerWidth > 760);

  return (
    <div className={classesPresentation} role="region" aria-label={resume ?? "Tableau de données"}>
      {/* Annonce du nombre de lignes pour lecteurs d'écran */}
      <p className="visually-hidden" role="status" aria-live="polite" aria-atomic="true">
        {compte === 0 ? "Aucune ligne affichée." : `${compte} ligne${compte > 1 ? "s" : ""} affichée${compte > 1 ? "s" : ""}.`}
      </p>

      {compte === 0 ? (
        <div className="ui-tableau-vide" role="status">
          {vide ?? (
            <div className="ui-etat-vide">
              <p className="ui-etat-vide-titre">Aucun résultat</p>
              <p className="ui-etat-vide-description">Aucune donnée ne correspond à vos critères.</p>
            </div>
          )}
        </div>
      ) : (
        <>
          {afficherTableau ? (
            <div className="ui-tableau-wrap">
              <table className="ui-tableau-table">
                {resume ? <caption className="visually-hidden">{resume}</caption> : null}
                <thead>
                  <tr>
                    {colonnes.map((colonne) => (
                      <th
                        key={colonne.cle}
                        scope="col"
                        className={`ui-tableau-th ${colonne.aligne ? `ui-tableau-th--${colonne.aligne}` : ""} ${colonne.cacheSurMobile ? "ui-tableau-th--cache-mobile" : ""}`}
                        style={colonne.minWidth ? { minWidth: colonne.minWidth } : undefined}
                        aria-sort={colonne.triable && colonne.triActif ? (colonne.sensTri === "desc" ? "descending" : "ascending") : colonne.triable ? "none" : undefined}
                      >
                        {colonne.triable ? (
                          <button
                            type="button"
                            className="ui-tableau-tri"
                            onClick={colonne.onTri}
                            title={`Trier par ${colonne.titre.toLowerCase()}`}
                          >
                            {colonne.titre}
                            <span className="ui-tableau-tri-fleche" aria-hidden="true">
                              {colonne.triActif ? (colonne.sensTri === "desc" ? "▼" : "▲") : "↕"}
                            </span>
                          </button>
                        ) : (
                          colonne.titre
                        )}
                      </th>
                    ))}
                  </tr>
                </thead>
                <tbody>
                  {lignesAffichage.map((ligne) => (
                    <tr
                      key={cleLigne(ligne)}
                      className="ui-tableau-tr"
                      onClick={surClicLigne ? () => surClicLigne(ligne) : undefined}
                      tabIndex={surClicLigne ? 0 : undefined}
                      role={surClicLigne ? "button" : undefined}
                      aria-label={surClicLigne ? "Ouvrir les détails" : undefined}
                      onKeyDown={surClicLigne ? (e) => { if (e.key === "Enter" || e.key === " ") { e.preventDefault(); surClicLigne(ligne); }} : undefined}
                    >
                      {colonnes.map((colonne) => (
                        <td
                          key={colonne.cle}
                          className={`ui-tableau-td ${colonne.aligne ? `ui-tableau-td--${colonne.aligne}` : ""} ${colonne.cacheSurMobile ? "ui-tableau-td--cache-mobile" : ""}`}
                        >
                          {colonne.rendu(ligne)}
                        </td>
                      ))}
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          ) : null}

          {carteMobile ? (
            <div className="ui-tableau-cartes" role="list" aria-label={resume}>
              {lignesAffichage.map((ligne) => (
                <article key={cleLigne(ligne)} className="ui-tableau-carte" role="listitem" tabIndex={surClicLigne ? 0 : undefined} onClick={surClicLigne ? () => surClicLigne(ligne) : undefined} onKeyDown={surClicLigne ? (e) => { if (e.key === "Enter" || e.key === " ") { e.preventDefault(); surClicLigne(ligne); }} : undefined}>
                  <header className="ui-tableau-carte-entete">
                    <h3 className="ui-tableau-carte-titre">{carteMobile.titre(ligne)}</h3>
                    {carteMobile.sousTitre ? <p className="ui-tableau-carte-sous-titre">{carteMobile.sousTitre(ligne)}</p> : null}
                  </header>
                  <div className="ui-tableau-carte-corps">
                    {colonnes
                      .filter((col) => !carteMobile.colonnes || carteMobile.colonnes.includes(col.cle))
                      .filter((col) => !col.cacheSurMobile)
                      .map((colonne) => (
                        <div key={colonne.cle} className="ui-tableau-carte-champ">
                          <dt className="ui-tableau-carte-label">{colonne.titre}</dt>
                          <dd className="ui-tableau-carte-valeur">{colonne.rendu(ligne)}</dd>
                        </div>
                      ))}
                  </div>
                </article>
              ))}
            </div>
          ) : null}
        </>
      )}
    </div>
  );
}

/** Cellule avec badge de statut */
export function CelluleBadge({ valeur, ton = "neutre", libelle }: { valeur: string | number; ton?: TonCellule; libelle?: string }) {
  return <Badge ton={ton}>{libelle ?? String(valeur)}</Badge>;
}

/** Cellule avec actions (boutons) */
export function CelluleActions({ actions }: { actions: ReactNode }) {
  return <div className="ui-tableau-actions">{actions}</div>;
}

/** Cellule avec texte tronqué */
export function CelluleTexte({ valeur, maxLength = 50 }: { valeur: string; maxLength?: number }) {
  if (valeur.length <= maxLength) return <span>{valeur}</span>;
  return (
    <span title={valeur} style={{ maxWidth: "200px", display: "inline-block", overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" }}>
      {valeur.slice(0, maxLength)}…
    </span>
  );
}

/** Cellule date relative */
export function CelluleDateRelative({ date }: { date: string | Date | null | undefined }) {
  if (!date) return <span className="ui-tableau-vide-cellule">—</span>;
  const d = new Date(date);
  const maintenant = new Date();
  const diffMs = maintenant.getTime() - d.getTime();
  const diffSec = Math.floor(diffMs / 1000);
  const diffMin = Math.floor(diffSec / 60);
  const diffHeure = Math.floor(diffMin / 60);
  const diffJour = Math.floor(diffHeure / 24);

  if (diffSec < 45) return <span title={d.toISOString()}>à l&#39;instant</span>;
  if (diffMin < 60) return <span title={d.toISOString()}>il y a {diffMin} min</span>;
  if (diffHeure < 24) return <span title={d.toISOString()}>il y a {diffHeure} h</span>;
  if (diffJour < 7) return <span title={d.toISOString()}>il y a {diffJour} j</span>;
  return <span title={d.toISOString()}>{d.toLocaleDateString("fr-FR", { day: "numeric", month: "short", year: "numeric" })}</span>;
}

/** Cellule montant */
export function CelluleMontant({ centimes, devise = "XFCFA" }: { centimes: number | null; devise?: string }) {
  if (centimes === null || centimes === undefined) return <span className="ui-tableau-vide-cellule">—</span>;
  const signe = centimes < 0 ? "-" : "";
  const abs = Math.abs(centimes);
  const entier = Math.floor(abs / 100);
  const decimales = abs % 100;
  const formate = new Intl.NumberFormat("fr-FR").format(entier);
  return <span className="ui-tableau-montant">{signe}{formate}{decimales ? `,${String(decimales).padStart(2, "0")}` : ""} <span className="ui-tableau-devise">{devise}</span></span>;
}