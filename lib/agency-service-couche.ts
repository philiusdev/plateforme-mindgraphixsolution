import type { SupabaseClient } from "@supabase/supabase-js";
import { NextResponse } from "next/server";

import {
  COLONNES_ABONNEMENT_ET_PLAN,
  COLONNES_AGENCE,
  COLONNES_BOUTON_FLOTTANT,
  COLONNES_DEMANDE,
  COLONNES_EVENEMENT,
  COLONNES_OFFRE,
  COLONNES_PRESTATION,
  lienPlan,
  lienService,
  type LigneAbonnementAvecPlan,
  type LigneAgenceSettings,
  type LigneDemande,
  type LigneEvenement,
  type LigneOffre,
  type LignePlan,
  type LigneService,
} from "@/lib/agency-shared-contract";

/**
 * Lecture de l'agence pour l'API consommee par les quatre sites.
 *
 * Cette couche ne met rien en forme : elle lit, elle isole, et elle rend au
 * contrat des lignes de la base. Tout ce qui se voit a l'ecran — libelles,
 * prix, disponibilite du bouton flottant — reste produit par
 * `agency-shared-contract.ts`, jamais ici. C'est ce qui garantit qu'un client
 * lit la meme chose sur Royal Shop, sur FaseMode et sur la vitrine.
 *
 * Deux invariants sont tenus ici plutot que dans les routes, parce que les
 * quatre lectures doivent les appliquer de facon identique :
 *
 *  - l'isolation entre espaces. `agency_services.tenant_id` est NULLABLE depuis
 *    la migration 202609290017 : NULL = prestation commune a tous les espaces,
 *    renseignee = prestation reservee a un espace. Un espace ne voit donc que
 *    « les communes, plus les siennes ». Une prestation reservee a un autre
 *    espace ne doit jamais apparaitre : c'est une fuite d'information commerciale
 *    entre clients concurrents, et elle serait visible de tous les clients de
 *    l'espace concurrent ;
 *  - le meme etat d'echec partout. Une table absente d'une base pas encore mise
 *    a jour se distingue d'une panne, et seule la seconde doit couper la page.
 */

/** Nombre de demandes renvoyees dans une reponse d'ecran. */
export const TAILLE_PAGE_DEMANDES = 50;

/** Historique d'un lot de demandes, groupe par demande. */
export type LectureEvenements = {
  parDemande: Map<string, LigneEvenement[]>;
  lisible: boolean;
};

/**
 * Colonnes de l'abonnement et de sa formule.
 *
 * Elles ne sont pas reditees ici : le contrat en est le seul redacteur, avec
 * `COLONNES_ABONNEMENT_ET_PLAN`, et cette couche ne fait que l'appliquer. Deux
 * listes egales ici et la-bas finiraient par diverger — une colonne ajoutee a
 * l'abonnement disparaitrait de cette lecture sans la moindre erreur, et le
 * site afficherait un champ vide sans savoir pourquoi.
 */

/** Echec de lecture : la table est nommee, le code et le message restent au journal. */
export type RefusLecture = {
  ok: false;
  table: string;
  /** Code PostgREST, vide si la lecture a echoue avant d'atteindre la base. */
  code: string;
  message: string;
};

export type Lecture<T> = { ok: true; valeur: T } | RefusLecture;

/**
 * Codes PostgREST d'une table ou d'une colonne absente.
 *
 * Ce ne sont pas des pannes : c'est une base sur laquelle la migration n'est pas
 * encore passee. Une lecture facultative peut s'y degrader, une lecture
 * indispensable doit y echouer comme devant n'importe quelle autre panne.
 */
const CODES_BASE_INCOMPLETE = ["42P01", "42703", "PGRST204"];

/** Vrai si la lecture a echoue parce que la base n'est pas a jour. */
export function baseIncomplete(refus: RefusLecture): boolean {
  return CODES_BASE_INCOMPLETE.includes(refus.code);
}

/**
 * 503 homogene pour une lecture impossible.
 *
 * Le detail technique part au journal, jamais au client : un code PostgREST ou
 * un nom de table dans une reponse donne a un visiteur de quoi travailler, et
 * au panneur de quoi chercher ailleurs.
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

function echec<T>(table: string, erreur: { code: string; message: string }): Lecture<T> {
  return { ok: false, table, code: erreur.code, message: erreur.message };
}

/** Espace illisible : aucune requete n'est construite a partir d'un identifiant douteux. */
function horsPortee<T>(): Lecture<T> {
  return { ok: false, table: "tenants", code: "", message: "Identifiant d'espace illisible." };
}

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

/**
 * Portee du catalogue pour un espace, en une seule condition.
 *
 * La condition SQL produite est
 *
 *     tenant_id is null or tenant_id = '<uuid de l''espace>'
 *
 * C'est le catalogue de l'espace : les prestations de l'agence, communes a tous,
 * plus celles que l'agence lui a reservees. Elle s'applique a la lecture du
 * catalogue comme a la relecture d'une prestation demandee, pour qu'un espace ne
 * puisse pas commander une prestation qui ne lui est pas proposee.
 *
 * `null` quand l'identifiant n'a pas la forme d'un uuid : il entre alors dans
 * une chaine de filtre, et une chaine de filtre ne se devine pas.
 */
function porteeEspace(tenantId: string): string | null {
  return UUID.test(tenantId) ? `tenant_id.is.null,tenant_id.eq.${tenantId}` : null;
}

/**
 * Identite de l'agence et configuration du bouton flottant.
 *
 * Les deux listes de colonnes du contrat sont lues ensemble parce que la
 * migration 202609290017 est appliquee : c'est elle qui rend le bouton flottant
 * reglable. `agency_settings` reste une table d'une seule ligne, d'ou le
 * `.eq("id", true)` et le `maybeSingle`.
 */
export async function lireAgence(
  supabase: SupabaseClient,
): Promise<Lecture<LigneAgenceSettings | null>> {
  const { data, error } = await supabase
    .from("agency_settings")
    .select(`${COLONNES_AGENCE},${COLONNES_BOUTON_FLOTTANT}`)
    .eq("id", true)
    .maybeSingle();
  if (error) return echec("agency_settings", error);
  return { ok: true, valeur: (data ?? null) as LigneAgenceSettings | null };
}

/**
 * Offres mises en avant, partagees par tous les sites.
 *
 * Le filtre sur `active` et le tri ne sont pas faits ici : `construireReponseAgence`
 * les applique deja, et les refaire ici serait deux fois la meme regle.
 */
export async function lireOffres(supabase: SupabaseClient): Promise<Lecture<LigneOffre[]>> {
  const { data, error } = await supabase.from("agency_offers").select(COLONNES_OFFRE);
  if (error) return echec("agency_offers", error);
  return { ok: true, valeur: (data ?? []) as unknown as LigneOffre[] };
}

/** Catalogue visible par l'espace : les prestations communes et les siennes. */
export async function lirePrestations(
  supabase: SupabaseClient,
  tenantId: string,
): Promise<Lecture<LigneService[]>> {
  const portee = porteeEspace(tenantId);
  if (portee === null) return horsPortee<LigneService[]>();

  const { data, error } = await supabase.from("agency_services").select(COLONNES_PRESTATION).or(portee);
  if (error) return echec("agency_services", error);
  return { ok: true, valeur: (data ?? []) as unknown as LigneService[] };
}

/**
 * Une prestation du catalogue de l'espace, ou `null` si elle n'y est pas.
 *
 * Le meme filtre de portee que le catalogue s'applique ici : une prestation
 * reservee a un autre espace n'existe pas pour cet appelant, et repondre « elle
 * n'existe pas » vaut mieux que repondre « elle existe, chez un concurrent ».
 */
export async function lirePrestation(
  supabase: SupabaseClient,
  tenantId: string,
  id: string,
): Promise<Lecture<LigneService | null>> {
  if (!UUID.test(id)) return { ok: true, valeur: null };
  const portee = porteeEspace(tenantId);
  if (portee === null) return horsPortee<LigneService | null>();

  const { data, error } = await supabase
    .from("agency_services")
    .select(COLONNES_PRESTATION)
    .eq("id", id)
    .or(portee)
    .maybeSingle();
  if (error) return echec("agency_services", error);
  return { ok: true, valeur: (data ?? null) as LigneService | null };
}

/** Abonnement de l'espace et formule qui le porte. */
export async function lireAbonnement(
  supabase: SupabaseClient,
  tenantId: string,
): Promise<Lecture<{ abonnement: LigneAbonnementAvecPlan | null; plan: LignePlan | null }>> {
  const { data, error } = await supabase
    .from("billing_subscriptions")
    .select(COLONNES_ABONNEMENT_ET_PLAN)
    .eq("tenant_id", tenantId)
    .maybeSingle();
  if (error) return echec("billing_subscriptions", error);
  if (!data) return { ok: true, valeur: { abonnement: null, plan: null } };

  const ligne = data as LigneAbonnementAvecPlan;
  return { ok: true, valeur: { abonnement: ligne, plan: lienPlan(ligne) } };
}

/**
 * Complete la couverture par abonnement des demandes lues.
 *
 * La jointure de `COLONNES_DEMANDE` ne reprend que les colonnes d'un affichage
 * de suivi, et `billing_plan_id` n'y est pas : sans elle, `presenterPrestation`
 * ne peut pas ecrire « Inclus dans votre abonnement », qui est le seul endroit ou
 * le client peut lire pourquoi sa demande est gratuite. On relit donc la colonne
 * qui manque sur les seules prestations concernees.
 *
 * La relecture porte le meme filtre de portee que le catalogue : elle ne peut
 * donc rien apprendre sur une prestation d'un autre espace, meme si une donnee
 * corrompue faisait reference a une.
 */
async function completerCouverture(
  supabase: SupabaseClient,
  tenantId: string,
  demandes: LigneDemande[],
): Promise<Lecture<LigneDemande[]>> {
  const identifiants = [
    ...new Set(
      demandes
        .map((demande) => demande.service_id)
        .filter((id): id is string => typeof id === "string" && id !== ""),
    ),
  ];
  if (identifiants.length === 0) return { ok: true, valeur: demandes };

  const portee = porteeEspace(tenantId);
  if (portee === null) return horsPortee<LigneDemande[]>();

  const { data, error } = await supabase
    .from("agency_services")
    .select("id,billing_plan_id")
    .in("id", identifiants)
    .or(portee);
  if (error) return echec("agency_services", error);

  const couvertures = new Map<string, string | null>(
    ((data ?? []) as unknown as LigneService[]).map((prestation) => [
      prestation.id,
      prestation.billing_plan_id ?? null,
    ]),
  );

  return {
    ok: true,
    valeur: demandes.map((demande) => {
      const service = lienService(demande);
      if (service === null) return demande;
      const billing_plan_id = couvertures.get(service.id) ?? null;
      if (billing_plan_id === service.billing_plan_id) return demande;
      return { ...demande, service: { ...service, billing_plan_id } };
    }),
  };
}

/**
 * Demandes de l'espace et de la boutique, de la plus recente a la plus ancienne.
 *
 * Le filtre porte sur les deux identifiants, jamais sur un seul. Une demande
 * dont le `site_id` aurait ete perdu reste donc invisible plutot que d'apparaitre
 * chez un autre site du meme espace.
 */
export async function lireDemandes(
  supabase: SupabaseClient,
  tenantId: string,
  siteId: string,
): Promise<Lecture<LigneDemande[]>> {
  if (!UUID.test(siteId)) return { ok: true, valeur: [] };

  const { data, error } = await supabase
    .from("agency_requests")
    .select(COLONNES_DEMANDE)
    .eq("tenant_id", tenantId)
    .eq("site_id", siteId)
    .order("created_at", { ascending: false })
    .limit(TAILLE_PAGE_DEMANDES);
  if (error) return echec("agency_requests", error);

  const demandes = (data ?? []) as unknown as LigneDemande[];
  return completerCouverture(supabase, tenantId, demandes);
}

/**
 * Couverture par abonnement d'une demande qu'on vient d'ecrire.
 *
 * Meme relecture que pour une liste, appelee sur la ligne qui vient d'etre
 * enregistree : la reponse de creation parle donc des memes choses que la
 * relecture ulterieure.
 */
export async function completerDemande(
  supabase: SupabaseClient,
  tenantId: string,
  demande: LigneDemande,
): Promise<Lecture<LigneDemande>> {
  const lecture = await completerCouverture(supabase, tenantId, [demande]);
  if (!lecture.ok) return lecture;
  return { ok: true, valeur: lecture.valeur[0] };
}

/**
 * Historique d'un lot de demandes, en une seule lecture.
 *
 * `lisible` vaut faux si l'historique n'a pas pu etre lu. Un suivi vide
 * affiche comme un dossier muet serait un faux silence : mieux vaut que
 * l'appelant le sache et echoue plutot que de montrer une demande sans vie.
 *
 * Cette lecture vit ici, et non dans le metier agent, parce que les deux
 * routes publiques en ont besoin : un client qui suit sa demande et un agent
 * qui la traitent lisent le meme historique. La laisser dans le metier obligeait
 * les routes publiques a charger le module agent — avec son controle d'acces et
 * son client serveur — pour une simple lecture de table.
 */
export async function lireEvenements(
  supabase: SupabaseClient,
  ids: string[],
): Promise<LectureEvenements> {
  const parDemande = new Map<string, LigneEvenement[]>();
  if (ids.length === 0) return { parDemande, lisible: true };

  const { data, error } = await supabase
    .from("agency_request_events")
    .select(COLONNES_EVENEMENT)
    .in("request_id", ids)
    .order("created_at", { ascending: true });
  if (error) {
    console.error("[mgs-api] Historique des demandes illisible.", error.message);
    return { parDemande, lisible: false };
  }

  for (const evenement of (data ?? []) as unknown as LigneEvenement[]) {
    const liste = parDemande.get(evenement.request_id);
    if (liste) liste.push(evenement);
    else parDemande.set(evenement.request_id, [evenement]);
  }
  return { parDemande, lisible: true };
}
