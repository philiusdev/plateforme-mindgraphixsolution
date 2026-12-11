import { NextResponse } from "next/server";

import type {
  LigneAbonnementAvecPlan,
  LigneAgenceSettings,
  LigneDemande,
  LigneEvenement,
  LigneOffre,
  LignePlan,
  LigneService,
} from "@/lib/agency-shared-contract";

/**
 * Ancienne couche de lecture de l'agence pour l'API consommee par les sites.
 *
 * Les lectures vivent desormais dans `mgs-vps` : la console relaie
 * `/api/v1/agency*` par `proxySite` et `/api/admin/agency*` par `proxyAdmin`.
 * Cette couche ne lit donc plus aucune table : chaque fonction historique
 * renvoie un refus de lecture explicite (`code: "NON_PORTEE"`), jamais une
 * liste vide qui passerait pour un catalogue ou un historique reellement vide.
 * Les types de contrat et le `503` homogene sont conserves pour les
 * appelants historiques et leurs tests.
 */

/** Nombre de demandes renvoyees dans une reponse d'ecran. */
export const TAILLE_PAGE_DEMANDES = 50;

/** Historique d'un lot de demandes, groupe par demande. */
export type LectureEvenements = {
  parDemande: Map<string, LigneEvenement[]>;
  lisible: boolean;
};

/** Echec de lecture : la table est nommee, le code et le message restent au journal. */
export type RefusLecture = {
  ok: false;
  table: string;
  /** Code de refus, vide si la lecture a echoue avant d'atteindre le service. */
  code: string;
  message: string;
};

export type Lecture<T> = { ok: true; valeur: T } | RefusLecture;

/** Message commun aux lectures retirees. */
const MESSAGE_NON_PORTE =
  "Lecture portée par mgs-vps : aucune donnée n’a été lue par cette console.";

/**
 * Codes d'une base incomplete.
 *
 * Conserve pour les appelants historiques : une lecture non portee n'est pas
 * une base incomplete, donc `baseIncomplete` renvoie `false` pour elle.
 */
const CODES_BASE_INCOMPLETE = ["42P01", "42703", "PGRST204"];

/** Vrai si la lecture a echoue parce que la base n'est pas a jour. */
export function baseIncomplete(refus: RefusLecture): boolean {
  return CODES_BASE_INCOMPLETE.includes(refus.code);
}

/**
 * 503 homogene pour une lecture impossible.
 *
 * Le detail technique part au journal, jamais au client.
 */
export function reponseIndisponible(
  refus: RefusLecture,
  quoi: string,
  message = "Service momentanément indisponible.",
): NextResponse {
  console.error(
    `[mgs-api] ${quoi} illisible (${refus.code || "sans code"}).`,
    refus.message,
  );
  return NextResponse.json({ error: message }, { status: 503 });
}

function refus<T>(table: string): Lecture<T> {
  return { ok: false, table, code: "NON_PORTEE", message: MESSAGE_NON_PORTE };
}

export async function lireAgence(
  _clientIgnore: unknown,
): Promise<Lecture<LigneAgenceSettings | null>> {
  return refus("agency_settings");
}

export async function lireOffres(
  _clientIgnore: unknown,
): Promise<Lecture<LigneOffre[]>> {
  return refus("agency_offers");
}

/** Catalogue visible par l'espace : les prestations communes et les siennes. */
export async function lirePrestations(
  _clientIgnore: unknown,
  _tenantId: string,
): Promise<Lecture<LigneService[]>> {
  return refus("agency_services");
}

export async function lirePrestation(
  _clientIgnore: unknown,
  _tenantId: string,
  _id: string,
): Promise<Lecture<LigneService | null>> {
  return refus("agency_services");
}

/** Abonnement de l'espace et formule qui le porte. */
export async function lireAbonnement(
  _clientIgnore: unknown,
  _tenantId: string,
): Promise<Lecture<{ abonnement: LigneAbonnementAvecPlan | null; plan: LignePlan | null }>> {
  return refus("billing_subscriptions");
}

export async function lireDemandes(
  _clientIgnore: unknown,
  _tenantId: string,
  _siteId: string,
): Promise<Lecture<LigneDemande[]>> {
  return refus("agency_requests");
}

/**
 * Couverture par abonnement d'une demande qu'on vient d'ecrire.
 *
 * La demande relue vient de `mgs-vps` avec sa couverture : rien a completer
 * ici, et completer depuis une base locale mentirait sur l'etat relu.
 */
export async function completerDemande(
  _clientIgnore: unknown,
  _tenantId: string,
  demande: LigneDemande,
): Promise<Lecture<LigneDemande>> {
  void demande;
  return refus("agency_services");
}

/**
 * Historique d'un lot de demandes.
 *
 * `lisible` vaut faux : un historique vide affiche comme un dossier muet serait
 * un faux silence. Les evenements viennent de `mgs-vps` dans la demande relue.
 */
export async function lireEvenements(
  _clientIgnore: unknown,
  _ids: string[],
): Promise<LectureEvenements> {
  return { parDemande: new Map(), lisible: false };
}
