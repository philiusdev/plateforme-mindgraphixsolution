/**
 * Export CSV des analytics d'un site, depuis les donnees affichees.
 *
 * Le panneau analytics charge deja ses series (fenetres 7/30/90 jours) :
 * l'export reprend exactement ces valeurs au moment du clic — serie par
 * jour, puis lignes par point d'acces — sans nouvel appel reseau et sans
 * valeur inventee. La serialisation et le telechargement restent ceux des
 * autres listes de la console (`serialiserCsv`, BOM UTF-8 et protection
 * anti-formule compris ; `televerserCsv` ajoute la date au nom de fichier).
 * Une valeur absente devient une cellule vide, jamais le texte « undefined ».
 */

import { serialiserCsv } from "../../lib/admin-csv.ts";

export type SerieExportAnalyticsSite = {
  date?: string | null;
  requetes?: number | null;
  erreurs?: number | null;
};

export type EndpointExportAnalyticsSite = {
  endpoint?: string | null;
  requetes?: number | null;
  erreurs?: number | null;
};

export type DonneesExportAnalyticsSite = {
  series?: readonly SerieExportAnalyticsSite[] | null;
  par_endpoint?: readonly EndpointExportAnalyticsSite[] | null;
};

export const ENTETES_CSV_ANALYTICS_SITE = [
  "Section",
  "Date",
  "Point d’accès",
  "Requêtes",
  "Erreurs",
] as const;

/** Une valeur absente rend une cellule vide, jamais « undefined ». */
function valeurOuVide(valeur: unknown): unknown {
  return valeur === null || valeur === undefined ? "" : valeur;
}

/**
 * Les lignes de l'export : d'abord la serie par jour affichee en graphique,
 * puis le tableau par point d'acces, dans le meme ordre que le panneau.
 */
export function lignesCsvAnalyticsSite(
  donnees: DonneesExportAnalyticsSite | null | undefined,
): unknown[][] {
  const series = Array.isArray(donnees?.series) ? donnees.series : [];
  const parEndpoint = Array.isArray(donnees?.par_endpoint) ? donnees.par_endpoint : [];
  return [
    ...series.map((jour) => [
      "Par jour",
      valeurOuVide(jour?.date),
      "",
      valeurOuVide(jour?.requetes),
      valeurOuVide(jour?.erreurs),
    ]),
    ...parEndpoint.map((ligne) => [
      "Par point d’accès",
      "",
      valeurOuVide(ligne?.endpoint),
      valeurOuVide(ligne?.requetes),
      valeurOuVide(ligne?.erreurs),
    ]),
  ];
}

/** Le contenu CSV complet des donnees affichees, en-tetes stables comprises. */
export function contenuCsvAnalyticsSite(
  donnees: DonneesExportAnalyticsSite | null | undefined,
): string {
  return serialiserCsv(ENTETES_CSV_ANALYTICS_SITE, lignesCsvAnalyticsSite(donnees));
}

/**
 * La base du nom de fichier, sans date ni extension (`televerserCsv` ajoute
 * `-AAAA-MM-JJ.csv`) : `analytics-<siteId court>`. Le panneau ne recoit que
 * l'identifiant du site, jamais son slug ; seul le premier segment (8
 * caracteres au plus) est garde, pas l'UUID complet.
 */
export function nomBaseFichierCsvAnalyticsSite(
  siteId: string | null | undefined,
): string {
  const court = (siteId ?? "")
    .split("-")[0]
    .replace(/[^A-Za-z0-9]/g, "")
    .slice(0, 8);
  return court ? `analytics-${court}` : "analytics-site";
}
