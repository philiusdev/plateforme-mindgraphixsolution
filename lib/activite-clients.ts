/**
 * Regles partagees de l'activite des clients et de son agregation par espace.
 *
 * Ce module est volontairement pur : aucune dependance a Next.js, a Supabase
 * ou au reseau. La route API s'en sert pour valider, plafonner et enrichir ce
 * que la base renvoie ; les tests l'importent directement pour verifier les
 * montants sur un jeu d'essai injecte.
 *
 * Choix documentes :
 * - les montants sont des ENTIERS (des francs CFA). La base stocke des
 *   `numeric` qui peuvent porter des decimales ; toute valeur lue passe par
 *   `entierMontant`, qui arrondit au franc le plus proche. Jamais de float
 *   cote client, jamais de chaine formatee cote serveur.
 * - la devise de reference du projet est XOF (`DEVISE_PAR_DEFAUT` dans
 *   `lib/agency-shared-contract.ts`), rendue « FCFA » a l'ecran.
 * - aucun role inferieur a `support` ne consulte l'activite agregee par
 *   espace. Le registre ne definit pas de permission `commerce.view` ;
 *   l'onglet « Boutiques » et la section agregee se bornent donc a
 *   `clients.view`, exactement comme la section `commerce` existante,
 *   doublable d'un rang minimal `support`.
 */
import {
  RANG_DES_NIVEAUX,
  roleAutorisePermission,
  type NiveauAdministration,
} from "./permissions-administration.ts";

/** Nombre de jours couverts par defaut par les indicateurs. */
export const PERIODE_PAR_DEFAUT_JOURS = 30;
/** Borne maximale de la periode : la retention des activites est de 90 jours. */
export const PERIODE_MAX_JOURS = 90;
/** Borne haute de la page : coherent avec le systeme de fenetrage serveur. */
export const PAGE_MAX = 10_000;
export const TAILLE_PAGE_MAX = 100;
export const TAILLE_BOUTIQUES = 20;
/** Nombre maximal d'espaces remontes par l'agregation, quelle que soit la plateforme. */
export const AGREGAT_LIMITE = 100;
export const AGREGAT_LIMITE_MAX = 500;

/**
 * Neutralise les caracteres semantiques pour les filtres `ilike` et pour
 * l'IDS PostgREST. Repris tel quel de la route : la recherche ne doit jamais
 * fabriquer un motif plus large que ce que la personne a saisi.
 */
export function echapperRecherche(valeur: string): string {
  return valeur
    .replace(/[,()"'`\\]/g, " ")
    .replace(/[%_]/g, (caractere) => `\\${caractere}`);
}

/**
 * Periode demandee, en jours entiers, entre 1 et PERIODE_MAX_JOURS.
 * `null` signifie « valeur invalide » ; l'appelant repond 400 plutot que de
 * deviner.
 */
export function normaliserPeriodeJours(valeur: unknown): number | null {
  const brut = typeof valeur === "string" ? valeur.trim() : valeur;
  const nombre = typeof brut === "number" ? brut : typeof brut === "string" ? Number(brut) : NaN;
  if (!Number.isFinite(nombre) || !Number.isInteger(nombre)) return null;
  if (nombre < 1 || nombre > PERIODE_MAX_JOURS) return null;
  return nombre;
}

/**
 * Convertit un montant en entier de francs.
 *
 * `numeric` de PostgreSQL peut porter des decimales ; un `NaN` ou un
 * `Infinity` ne doit jamais traverser la reponse. L'arrondi est au franc le
 * plus proche (comportement de `Math.round`) : la somme est calculee par la
 * base sur des reels, l'entier final porte la convention d'affichage.
 */
export function entierMontant(valeur: unknown): number {
  const nombre = typeof valeur === "number"
    ? valeur
    : typeof valeur === "string"
      ? Number(valeur)
      : NaN;
  if (!Number.isFinite(nombre)) return 0;
  return Math.round(nombre);
}

/** Compteur entier d'evenements : negatif ou illisible vaut 0. */
export function entierCompte(valeur: unknown): number {
  const nombre = typeof valeur === "number"
    ? valeur
    : typeof valeur === "string"
      ? Number(valeur)
      : NaN;
  if (!Number.isFinite(nombre) || nombre <= 0) return 0;
  return Math.floor(nombre);
}

/**
 * Panier moyen en entier de francs ; 0 quand il n'y a aucune commande.
 * Arrondi au franc le plus proche — jamais de fraction de franc affichee.
 */
export function calculerPanierMoyen(montantEntier: number, achats: number): number {
  if (!Number.isFinite(montantEntier) || !Number.isFinite(achats) || achats <= 0) return 0;
  return Math.round(entierMontant(montantEntier) / Math.trunc(achats));
}

/**
 * L'activite agregee par espace est reservee au rang `support` et au-dela,
 * et requiert la permission `clients.view` du systeme existant — c'est la
 * permission que la section « Boutiques » (commerce) utilise deja, le
 * registre ne portant pas de `commerce.view`.
 */
export function roleAutoriseAgregat(role: NiveauAdministration): boolean {
  return roleAutorisePermission(role, "clients.view")
    && RANG_DES_NIVEAUX[role] >= RANG_DES_NIVEAUX.support;
}

/**
 * Reconnais les erreurs « la fonction n'existe pas encore » : la migration
 * 202611160006 livre les parametres de periode. Tant qu'elle n'est pas
 * appliquee, la route degrade au comportement historique plutot que de
 * refuser toute la page.
 */
export function estFonctionAbsente(
  erreur: { code?: unknown; message?: unknown } | null | undefined,
): boolean {
  if (!erreur) return false;
  const code = typeof erreur.code === "string" ? erreur.code : "";
  if (code === "PGRST202" || code === "42883") return true;
  const message = typeof erreur.message === "string" ? erreur.message : "";
  return /could not find the function|function [\w.(), ]+ does not exist/i.test(message);
}

export type StatistiquesBrutesActivite = {
  periode_jours: number;
  actions: number;
  clients: number;
  commandes: number;
  montant: number;
  boutiques_actives: number;
};

export type StatistiquesActiviteClients = Omit<StatistiquesBrutesActivite, "commandes" | "montant" | "periode_jours"> & {
  /** Periode reellement couverte par la base, en jours (90 si la migration n'est pas appliquee). */
  periode_jours: number;
  /** Nombre d'achats (commandes) sur la periode : entiere sources identiques. */
  achats: number;
  /** Conserve pour compatibilite : alias entier de `achats`. */
  commandes: number;
  /** Montant total en entier de francs. */
  montant: number;
  /** Panier moyen en entier de francs. */
  panier_moyen: number;
};

/** Normalise les indicateurs bruts de la base en montants et compteurs entiers. */
export function enrichirStatistiques(brutes: StatistiquesBrutesActivite): StatistiquesActiviteClients {
  const achats = entierCompte(brutes.commandes);
  const montant = entierMontant(brutes.montant);
  const periodeBrute = Number(brutes.periode_jours);
  const periode_jours = Number.isFinite(periodeBrute) && periodeBrute >= 1
    ? Math.trunc(periodeBrute)
    : PERIODE_PAR_DEFAUT_JOURS;
  return {
    periode_jours,
    actions: entierCompte(brutes.actions),
    clients: entierCompte(brutes.clients),
    achats,
    commandes: achats,
    montant,
    boutiques_actives: entierCompte(brutes.boutiques_actives),
    panier_moyen: calculerPanierMoyen(montant, achats),
  };
}

const MOTIF_UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

/** Une ligne d'activite agregee par espace, entieres uniquement. */
export type LigneAgregatEspace = {
  tenant_id: string;
  slug: string;
  name: string;
  actions: number;
  achats: number;
  montant: number;
  /** Horodatage ISO de la derniere activite sur la periode, sinon null. */
  derniere_activite: string | null;
};

/**
 * Lit une ligne d'agregat renvoyee par la base. Une seule ligne illisible
 * invalide tout le bloc : afficher un total partiel sans le dire est pire
 * que de masquer la section.
 */
export function ligneAgregatDepuis(brut: unknown): LigneAgregatEspace | null {
  if (!brut || typeof brut !== "object" || Array.isArray(brut)) return null;
  const ligne = brut as Record<string, unknown>;
  if (typeof ligne.tenant_id !== "string" || !MOTIF_UUID.test(ligne.tenant_id)) return null;
  if (typeof ligne.slug !== "string" || typeof ligne.name !== "string") return null;
  const derniere = ligne.derniere_activite;
  if (derniere !== null && derniere !== undefined) {
    if (typeof derniere !== "string" || Number.isNaN(Date.parse(derniere))) return null;
  }
  return {
    tenant_id: ligne.tenant_id,
    slug: ligne.slug,
    name: ligne.name,
    actions: entierCompte(ligne.actions),
    achats: entierCompte(ligne.achats),
    montant: entierMontant(ligne.montant),
    derniere_activite: typeof derniere === "string" ? derniere : null,
  };
}

/** Tri deterministe : montant decroissant, puis activite, puis nom. */
export function trierAgregats(lignes: LigneAgregatEspace[]): LigneAgregatEspace[] {
  return [...lignes].sort((a, b) =>
    b.montant - a.montant
    || b.achats - a.achats
    || b.actions - a.actions
    || a.name.localeCompare(b.name, "fr")
    || a.tenant_id.localeCompare(b.tenant_id));
}

/** Sommes entieres d'un ensemble de lignes d'agregat. */
export function totaliserAgregats(lignes: LigneAgregatEspace[]): {
  actions: number;
  achats: number;
  montant: number;
} {
  return lignes.reduce(
    (total, ligne) => ({
      actions: total.actions + ligne.actions,
      achats: total.achats + ligne.achats,
      montant: total.montant + ligne.montant,
    }),
    { actions: 0, achats: 0, montant: 0 },
  );
}

/**
 * Trie puis plafonne les lignes d'agregat. `total_espaces` porte le nombre
 * d'espaces ayant une activite sur la periode AVANT plafonnement, pour que le
 * client puisse annoncer « les N premiers espaces » sans deviner.
 */
export function bornerAgregats(
  lignes: LigneAgregatEspace[],
  limite: number = AGREGAT_LIMITE,
): { lignes: LigneAgregatEspace[]; total_espaces: number; tronquee: boolean } {
  const plafond = Math.max(1, Math.min(AGREGAT_LIMITE_MAX, Math.trunc(limite)));
  const triees = trierAgregats(lignes);
  return {
    lignes: triees.slice(0, plafond),
    total_espaces: triees.length,
    tronquee: triees.length > plafond,
  };
}
