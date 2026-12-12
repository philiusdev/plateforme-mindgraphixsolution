/**
 * Les vues enregistrees sur l'appareil.
 *
 * ---------------------------------------------------------------------------
 * POURQUOI CE MODULE
 * ---------------------------------------------------------------------------
 * L'operateur qui filtre la liste des sites sur « hors ligne », recharge la
 * page par reflexe, et se retrouve sur cinquante mille sites non filtres — le
 * filtre etait un etat de React, pas une preference. Une console qui laisse
 * echapper ses reglages se fait contourner : l'operateur finit par ne plus
 * jamais charger la page, ou par refaire le tri a la main a chaque fois.
 *
 * Cet etat-la vit donc sur le poste (localStorage, prefixe `mgs:view:`), jamais
 * sur le serveur : il ne contient aucune donnee de session, aucune adresse,
 * aucun secret — uniquement le filtre affichable que l'ecran porte deja. Il est
 * relu au demarrage ; une valeur corrompue ou d'une version anterieure rend
 * la vue par defaut, jamais un ecran casse.
 *
 * La pagination n'est PAS restauree : un filtre se reprend, une page 87
 * d'hier ne veut plus rien dire. Seule la taille de page survit, comme une
 * preference d'affichage.
 */

import {
  TAILLES_PAGE,
  TRI_SITES,
  type FiltreArchive,
  type FiltreLiaisonSite,
  type FiltreTypeSite,
  type FiltresSites,
  type SensTri,
  type TriSites,
} from "./contrat.ts";

export const PREFIXE_CLE_VUE = "mgs:view:";
export const CLE_VUE_SITES = `${PREFIXE_CLE_VUE}sites`;

export type EtatVueSites = Pick<
  FiltresSites,
  "saisie" | "etat" | "archive" | "type" | "liaison" | "tri" | "sens" | "taille"
>;

const ARCHIVES_CONNUES: readonly FiltreArchive[] = ["actifs", "archives", "tous"];
const SENS_CONNUS: readonly SensTri[] = ["asc", "desc"];
/** Les types de site que la liste sait filtrer (voir tableau-sites). */
export const TYPES_SITES_CONNUS: readonly FiltreTypeSite[] = [
  "",
  "boutique",
  "vitrine",
  "application",
  "custom",
];
/** Les liaisons que la liste sait filtrer : `lie` = depot et projet presents. */
export const LIAISONS_SITES_CONNUES: readonly FiltreLiaisonSite[] = ["", "lie", "non-lie"];
/** Les etats que la liste des sites sait afficher (voir tableau-sites). */
export const ETATS_SITES_CONNUS: readonly string[] = [
  "",
  "joignable",
  "injoignable",
  "inconnu",
  "actif",
  "sans-visite",
];
const SAISIE_MAX = 120;

/** La vue enregistree, sous la forme stable ecrite sur le poste. */
export function serialiserEtatVueSites(etat: EtatVueSites): string {
  return JSON.stringify({
    saisie: etat.saisie,
    etat: etat.etat,
    archive: etat.archive,
    type: etat.type,
    liaison: etat.liaison,
    tri: etat.tri,
    sens: etat.sens,
    taille: etat.taille,
  });
}

function chaine(valeur: unknown, maximum: number): string | null {
  if (typeof valeur !== "string") return null;
  const nettoyee = valeur.slice(0, maximum);
  return nettoyee;
}

/**
 * La vue relue depuis son ecriture, ou `null` si elle n'est pas exploitable.
 *
 * Tout-ou-rien : un champ invalide invalide la vue entiere plutot que de
 * melanger un tri d'hier et un filtre d'aujourd'hui. Les cles inconnues sont
 * simplement ignorees — une version future peut en ajouter sans faire echouer
 * cette lecture.
 */
export function deserialiserEtatVueSites(brut: string | null | undefined): EtatVueSites | null {
  if (typeof brut !== "string" || !brut.trim()) return null;
  let valeur: unknown;
  try {
    valeur = JSON.parse(brut);
  } catch {
    return null;
  }
  if (!valeur || typeof valeur !== "object") return null;
  const candidat = valeur as Record<string, unknown>;

  const saisie = chaine(candidat.saisie, SAISIE_MAX);
  if (saisie === null) return null;

  const etat = chaine(candidat.etat, 40);
  if (etat === null || !ETATS_SITES_CONNUS.includes(etat)) return null;

  const archive = candidat.archive;
  if (typeof archive !== "string" || !ARCHIVES_CONNUES.includes(archive as FiltreArchive)) return null;

  // Une vue ecrite avant l'ajout de ces deux cles reste relisable avec les
  // valeurs par defaut ; une cle presente mais hors domaine invalide la vue.
  const type = candidat.type === undefined ? "" : chaine(candidat.type, 40);
  if (type === null || !(TYPES_SITES_CONNUS as readonly string[]).includes(type)) return null;

  const liaison = candidat.liaison === undefined ? "" : chaine(candidat.liaison, 40);
  if (liaison === null || !(LIAISONS_SITES_CONNUES as readonly string[]).includes(liaison)) return null;

  const tri = candidat.tri;
  if (typeof tri !== "string" || !(TRI_SITES as readonly string[]).includes(tri)) return null;

  const sens = candidat.sens;
  if (typeof sens !== "string" || !SENS_CONNUS.includes(sens as SensTri)) return null;

  const tailleBrute = candidat.taille;
  const taille = typeof tailleBrute === "number" && Number.isFinite(tailleBrute)
    ? Math.trunc(tailleBrute)
    : null;
  if (taille === null || !(TAILLES_PAGE as readonly number[]).includes(taille)) return null;

  return {
    saisie,
    etat,
    archive: archive as FiltreArchive,
    type: type as FiltreTypeSite,
    liaison: liaison as FiltreLiaisonSite,
    tri: tri as TriSites,
    sens: sens as SensTri,
    taille,
  };
}

/** La vue enregistree, ou `null` sur le serveur, sans stockage, ou sur une valeur illisible. */
export function lireEtatVueSites(): EtatVueSites | null {
  if (typeof window === "undefined") return null;
  try {
    return deserialiserEtatVueSites(window.localStorage.getItem(CLE_VUE_SITES));
  } catch {
    // Stockage refuse ou plein : la vue par defaut s'ouvre, sans erreur.
    return null;
  }
}

/** Ecrit la vue ; l'echec du stockage ne casse jamais l'ecran. */
export function ecrireEtatVueSites(etat: EtatVueSites): void {
  if (typeof window === "undefined") return;
  try {
    window.localStorage.setItem(CLE_VUE_SITES, serialiserEtatVueSites(etat));
  } catch {
    // Navigation privee ou quota depasse : le filtre reste celui de la session.
    /* volontaire : best-effort */
    console.debug("[etat-vue] Filtres Sites non enregistrés ; stockage indisponible.");
  }
}
