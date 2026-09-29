import { createClient, type SupabaseClient } from "@supabase/supabase-js";
import { NextResponse } from "next/server";

import {
  STATUTS_TERMINAUX,
  type Action,
  type ActionCharge,
  type Statut,
  type TypeActeur,
  type TypeEvenement,
} from "@/lib/agency-validation";
import { estAdministrateurPlateforme } from "@/lib/platform-admin-auth";
import { getAdminClient } from "@/lib/supabase-admin";
import { creerClientServeur } from "@/lib/supabase/server";

/**
 * Metier des demandes de prestation : ce que l'API montre au client, ce que
 * l'agent peut faire dessus, et qui a le droit de le faire.
 *
 * Trois invariants sont tenus ici plutot que dans les routes, parce que les
 * quatre endpoints les partagent :
 *
 *  - une demande gratuite ne s'affiche jamais avec un montant nul. Un `0` a
 *    l'ecran se lit comme une erreur de saisie, pas comme une absence de
 *    prix : la reponse porte donc « Inclus », ou le montant formate ;
 *  - une transition d'etat passe toujours par la table `TRANSITIONS`, et elle
 *    ecrit toujours son evenement de suivi. On ne livre pas une demande
 *    annulee, et `livree` demande l'avis de la fonction de cloture de la base ;
 *  - l'ecriture d'un evenement ne peut pas reussir si l'ecriture de l'etat a
 *    echoue, ni l'inverse : en cas de panne a mi-parcours, l'etat est remis a
 *    sa valeur precedente plutot que de laisser un suivi qui ment.
 */

/** Colonnes lues, jamais `*` : la forme de la reponse est explicite. */
export const COLONNES_DEMANDE =
  "id,tenant_id,service_id,site_id,requester_user_id,requester_name,requester_email,requester_phone," +
  "subject,description,status,quoted_price_cents,currency,is_paid,due_at,paid_at,created_at,updated_at," +
  "service:agency_services(id,code,title,is_free,price_cents,currency,turnaround_hours)";

export const COLONNES_EVENEMENT =
  "id,request_id,actor_type,actor_id,actor_label,event_type,detail,created_at";

export type ServiceLie = {
  id: string;
  code: string;
  title: string;
  is_free: boolean;
  price_cents: number | null;
  currency: string;
  turnaround_hours: number | null;
};

export type LigneDemande = {
  id: string;
  tenant_id: string;
  service_id: string | null;
  site_id: string | null;
  requester_user_id: string | null;
  requester_name: string;
  requester_email: string;
  requester_phone: string | null;
  subject: string;
  description: string | null;
  status: Statut;
  quoted_price_cents: number | null;
  currency: string;
  is_paid: boolean;
  due_at: string | null;
  paid_at: string | null;
  created_at: string;
  updated_at: string;
  service: ServiceLie | ServiceLie[] | null;
};

export type LigneEvenement = {
  id: string;
  request_id: string;
  actor_type: TypeActeur;
  actor_id: string | null;
  actor_label: string;
  event_type: TypeEvenement;
  detail: string | null;
  created_at: string;
};

/**
 * Libelles de statut.
 *
 * Deux jeux, et non un seul : cote client, « En attente de votre reponse » est
 * la seule formulation qui ne parle pas d'interne a un visiteur ; cote agence,
 * « En attente du client » designe sans ambiguite la file de travail. Le code
 * brut ne remplace jamais ces libelles, il accompagne seulement : une ecrans
 * de tri a besoin de l'un, un humain de l'autre.
 */
const LIBELLE_STATUT_CLIENT: Record<Statut, string> = {
  nouvelle: "En attente de devis",
  en_cours: "En cours de traitement",
  en_attente_client: "En attente de votre réponse",
  livree: "Livrée",
  annulee: "Annulée",
  refusee: "Refusée",
};

const LIBELLE_STATUT_AGENT: Record<Statut, string> = {
  nouvelle: "Nouvelle",
  en_cours: "En cours de traitement",
  en_attente_client: "En attente du client",
  livree: "Livrée",
  annulee: "Annulée",
  refusee: "Refusée",
};

const LIBELLE_EVENEMENT: Record<TypeEvenement, string> = {
  created: "Demande envoyée",
  quoted: "Devis envoyé",
  accepted: "Devis accepté",
  declined: "Devis refusé",
  in_progress: "Traitement commencé",
  delivered: "Prestation livrée",
  cancelled: "Demande annulée",
  paid: "Paiement enregistré",
  note: "Note de l'agence",
};

export function libelleStatut(statut: Statut, vue: "client" | "agent"): string {
  return vue === "client" ? LIBELLE_STATUT_CLIENT[statut] : LIBELLE_STATUT_AGENT[statut];
}

export type Prix = {
  gratuite: boolean;
  montant_cents: number | null;
  devise: string;
  libelle: string;
};

/**
 * Prix d'une demande, tel qu'affiche.
 *
 * Regle : un montant nul ou absent est une demande gratuite, et se dit
 * « Inclus ». `devis_en_attente` separe le cas « pas encore chiffre » du cas
 * « chiffre a zero » : les deux n'ont pas le meme sens pour le lecteur, et un
 * « Inclus » affiche sur une prestation payante dont le devis n'est pas
 * encore sorti serait un mensonge d'ecran.
 */
export function decrirePrix(
  montantCents: number | null | undefined,
  devise: string,
): Prix & { devis_en_attente: boolean } {
  const devisEnAttente = montantCents === null || montantCents === undefined;
  const gratuite = devisEnAttente || montantCents === 0;
  return {
    gratuite,
    montant_cents: gratuite ? null : (montantCents as number),
    devise,
    libelle: gratuite ? "Inclus" : formaterMontant(montantCents as number, devise),
    devis_en_attente: devisEnAttente,
  };
}

export function formaterMontant(montantCents: number, devise: string): string {
  try {
    return new Intl.NumberFormat("fr-FR", {
      style: "currency",
      currency: devise,
      maximumFractionDigits: 2,
    }).format(montantCents / 100);
  } catch {
    return `${(montantCents / 100).toFixed(2)} ${devise}`;
  }
}

function formaterDate(iso: string): string | null {
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) return null;
  try {
    return new Intl.DateTimeFormat("fr-FR", { dateStyle: "long" }).format(date);
  } catch {
    return date.toISOString().slice(0, 10);
  }
}

/**
 * PostgREST renvoie un objet pour un lien many-to-one, mais un tableau
 * des qu'il ne parvient pas a resoudre la relation. On lit les deux plutot que
 * de dependre de cette nuance : une demande dont la prestation a disparu du
 * catalogue doit encore s'afficher.
 */
function serviceLie(valeur: LigneDemande["service"]): ServiceLie | null {
  if (!valeur) return null;
  if (Array.isArray(valeur)) return valeur[0] ?? null;
  return valeur;
}

/**
 * Demande presentee a la boutique qui l'a deposee.
 *
 * Le client final voit des mots, pas des codes : le statut porte son libelle,
 * le prix porte « Inclus » quand il n'y a rien a payer, et un montant formate
 * quand il y en a un. Le code du statut accompagne le libelle, parce que
 * l'ecran a besoin de savoir ou il se trouve, mais il n'est jamais ce qui
 * s'affiche.
 */
export function presenterDemandeClient(
  demande: LigneDemande,
  evenements: LigneEvenement[],
) {
  const service = serviceLie(demande.service);
  return {
    id: demande.id,
    reference: demande.id.slice(0, 8).toUpperCase(),
    objet: demande.subject,
    description: demande.description,
    statut: demande.status,
    statut_libelle: libelleStatut(demande.status, "client"),
    service: service
      ? {
          id: service.id,
          code: service.code,
          titre: service.title,
          gratuit: service.is_free,
          delai_heures: service.turnaround_hours,
        }
      : null,
    prix: decrirePrix(demande.quoted_price_cents, demande.currency),
    paiement: {
      reglee: demande.is_paid,
      payee_le: demande.paid_at,
      echeance: demande.due_at,
    },
    demandeur: {
      nom: demande.requester_name,
      email: demande.requester_email,
      telephone: demande.requester_phone,
    },
    cree_le: demande.created_at,
    mis_a_jour_le: demande.updated_at,
    evenements: evenements.map((evenement) => ({
      type: evenement.event_type,
      libelle: LIBELLE_EVENEMENT[evenement.event_type] ?? evenement.event_type,
      acteur: evenement.actor_label,
      acteur_type: evenement.actor_type,
      detail: evenement.detail,
      le: evenement.created_at,
    })),
  };
}

/**
 * Meme demande, presentee pour le tableau de bord de l'agence.
 *
 * Elle garde les colonnes telles quelles — `status`, `quoted_price_cents`,
 * `is_paid`, `created_at` — parce que l'agent trie, filtre et compare sur ces
 * grandeurs, et qu'un libelle traduit ne se trie pas. Les libelles viennent en
 * plus, jamais a la place : c'est l'affichage qui les consomme.
 */
export function presenterDemandeAgent(
  demande: LigneDemande,
  evenements: LigneEvenement[],
  libelles: { espace?: string | null; site?: string | null } = {},
) {
  const service = serviceLie(demande.service);
  return {
    id: demande.id,
    reference: demande.id.slice(0, 8).toUpperCase(),
    subject: demande.subject,
    description: demande.description,
    status: demande.status,
    statut_libelle: libelleStatut(demande.status, "agent"),
    service_id: demande.service_id,
    service_code: service?.code ?? null,
    service_title: service?.title ?? null,
    site_id: demande.site_id,
    site_name: libelles.site ?? null,
    tenant_id: demande.tenant_id,
    espace: libelles.espace ?? null,
    requester_name: demande.requester_name,
    requester_email: demande.requester_email,
    requester_phone: demande.requester_phone,
    requester_user_id: demande.requester_user_id,
    quoted_price_cents: demande.quoted_price_cents,
    currency: demande.currency,
    prix: decrirePrix(demande.quoted_price_cents, demande.currency),
    is_paid: demande.is_paid,
    paid_at: demande.paid_at,
    due_at: demande.due_at,
    paiement: {
      reglee: demande.is_paid,
      payee_le: demande.paid_at,
      echeance: demande.due_at,
    },
    /**
     * Indicatif, pas une autorisation : c'est la meme regle que celle de la
     * base, appliquee ici pour que l'agent sache quoi proposer. La fonction
     * `agency_demande_peut_etre_cloturee` reste seule fait foi, et elle est
     * rappelee au moment de livrer.
     */
    peut_etre_cloturee:
      !STATUTS_TERMINAUX.includes(demande.status) &&
      (decrirePrix(demande.quoted_price_cents, demande.currency).gratuite || demande.is_paid),
    created_at: demande.created_at,
    updated_at: demande.updated_at,
    evenements: evenements.map((evenement) => ({
      id: evenement.id,
      event_type: evenement.event_type,
      event_label: LIBELLE_EVENEMENT[evenement.event_type] ?? evenement.event_type,
      actor_type: evenement.actor_type,
      actor_label: evenement.actor_label,
      detail: evenement.detail,
      created_at: evenement.created_at,
    })),
  };
}

export type LectureEvenements = {
  parDemande: Map<string, LigneEvenement[]>;
  lisible: boolean;
};

/**
 * Historique d'un lot de demandes, en une seule lecture.
 *
 * `lisible` vaut faux si l'historique n'a pas pu etre lu. Un suivi vide
 * affiche comme un dossier muet serait un faux silence : mieux vaut que
 * l'appelant le sache et echoue plutot que de montrer une demande sans vie.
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
    console.error("[mgs-agence] Historique des demandes illisible.", error.message);
    return { parDemande, lisible: false };
  }

  for (const evenement of (data ?? []) as unknown as LigneEvenement[]) {
    const liste = parDemande.get(evenement.request_id);
    if (liste) liste.push(evenement);
    else parDemande.set(evenement.request_id, [evenement]);
  }
  return { parDemande, lisible: true };
}

/* ------------------------------------------------------------------------- *
 * Qui peut agir
 * ------------------------------------------------------------------------- */

export type Agent = {
  email: string;
  userId: string | null;
  /** Etiquette ecrite dans le suivi : au plus 120 caracteres, jamais vide. */
  libelle: string;
  /** Espaces administrables, ou `null` pour l'administrateur de la plateforme. */
  portee: string[] | null;
  supabase: SupabaseClient;
};

type SessionLue = { supabase: SupabaseClient; utilisateurId: string | null; email: string | null };

/**
 * Session de la personne connectee.
 *
 * Deux sources, dans le meme ordre que le reste de l'administration : le
 * cookie `httpOnly` pose par `/api/admin/session`, puis l'en-tete `Bearer`
 * pour les appels d'API. Le client rendu ici emporte le jeton de la personne,
 * car la lecture du registre des administrateurs passe par une politique RLS
 * qui n'autorise que `authenticated`.
 */
async function lireSession(request: Request): Promise<SessionLue> {
  const url = process.env.NEXT_PUBLIC_SUPABASE_URL;
  const cleAnonyme = process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY;
  if (!url || !cleAnonyme) throw new Error("Configuration Supabase absente.");

  const jeton = request.headers.get("authorization")?.match(/^Bearer\s+(.+)$/i)?.[1];
  if (jeton) {
    const supabase = createClient(url, cleAnonyme, {
      auth: { autoRefreshToken: false, persistSession: false },
      global: { headers: { Authorization: `Bearer ${jeton}` } },
    });
    const { data } = await supabase.auth.getUser(jeton);
    return { supabase, utilisateurId: data.user?.id ?? null, email: data.user?.email ?? null };
  }

  const supabase = await creerClientServeur();
  const { data } = await supabase.auth.getUser();
  return { supabase, utilisateurId: data.user?.id ?? null, email: data.user?.email ?? null };
}

type Acces =
  | { agent: Agent; reponse: null }
  | { agent: null; reponse: NextResponse };

/**
 * Garde d'acces de l'espace d'administration des demandes.
 *
 * Ce n'est **pas** `authenticateSite`. La cle de site prouve qu'un appel vient
 * d'une boutique cliente, pas d'un agent : l'accepter ici donnerait a chaque
 * boutique le droit de lire et de faire avancer les demandes de tous les
 * espaces, y compris les notes internes et les reglements. Un site client n'a
 * donc aucun acces a ces routes, quel que soit le jeton qu'il presente.
 *
 * Deux origines sont admises :
 *
 *  - l'administrateur de la plateforme, dont la session est contree par le
 *    registre `platform_admins` : il pilote tous les espaces ;
 *  - un administrateur nomme d'un espace (`owner` ou `admin` dans
 *    `tenant_memberships`), et lui seul, sur les espaces qui le concernent.
 *    Sa portee est une liste fermee, jamais « tout sauf une exception » : c'est
 *    elle qui est appliquee a chaque lecture et a chaque ecriture, donc une
 *    demande d'un espace etranger n'existe pas pour lui.
 */
export async function exigerEspaceAdmin(request: Request): Promise<Acces> {
  if (!process.env.NEXT_PUBLIC_SUPABASE_URL || !process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY) {
    return {
      agent: null,
      reponse: NextResponse.json(
        { error: "L’accès administrateur n’est pas configuré." },
        { status: 503 },
      ),
    };
  }

  let session: SessionLue;
  try {
    session = await lireSession(request);
  } catch (erreur) {
    console.error("[mgs-agence] Session illisible.", erreur);
    return {
      agent: null,
      reponse: NextResponse.json({ error: "Accès temporairement indisponible." }, { status: 503 }),
    };
  }

  if (!session.utilisateurId || !session.email) {
    return {
      agent: null,
      reponse: NextResponse.json({ error: "Connexion requise." }, { status: 401 }),
    };
  }

  let administrateurPlateforme: boolean;
  try {
    administrateurPlateforme = await estAdministrateurPlateforme(session.supabase, session.email);
  } catch (erreur) {
    console.error("[mgs-agence] Registre des administrateurs illisible.", erreur);
    return {
      agent: null,
      reponse: NextResponse.json({ error: "Accès temporairement indisponible." }, { status: 503 }),
    };
  }

  const supabase = getAdminClient();
  const libelle = session.email.trim().slice(0, 120) || "Administrateur";
  const base = { email: session.email, userId: session.utilisateurId, libelle, supabase };

  if (administrateurPlateforme) {
    return { agent: { ...base, portee: null }, reponse: null };
  }

  const { data: appartenances, error: erreurAppartenances } = await supabase
    .from("tenant_memberships")
    .select("tenant_id")
    .eq("user_id", session.utilisateurId)
    .in("role", ["owner", "admin"]);
  if (erreurAppartenances) {
    console.error("[mgs-agence] Appartenances illisibles.", erreurAppartenances.message);
    return {
      agent: null,
      reponse: NextResponse.json({ error: "Accès temporairement indisponible." }, { status: 503 }),
    };
  }

  const portee = [...new Set((appartenances ?? []).map((ligne) => ligne.tenant_id as string))];
  if (portee.length === 0) {
    return {
      agent: null,
      reponse: NextResponse.json(
        { error: "Accès réservé aux administrateurs d’un espace." },
        { status: 403 },
      ),
    };
  }

  return { agent: { ...base, portee }, reponse: null };
}

/* ------------------------------------------------------------------------- *
 * Transitions
 * ------------------------------------------------------------------------- */

type Transition = {
  /** Etats depuis lesquels l'action est possible. */
  depuis: readonly Statut[];
  /** Etat d'arrivee, ou `null` si l'action ne change pas l'etat. */
  vers: Statut | null;
  evenement: TypeEvenement;
  /** Explication lue par l'agent quand la transition est refusee. */
  impossible: (libelleStatutCourant: string) => string;
};

const OUVERT: readonly Statut[] = ["nouvelle", "en_cours", "en_attente_client"];

const TRANSITIONS: Record<Action, Transition> = {
  chiffrer: {
    depuis: ["nouvelle", "en_attente_client"],
    vers: "en_attente_client",
    evenement: "quoted",
    impossible: (l) => `Un devis ne peut pas être émis pour une demande « ${l} ».`,
  },
  accepter: {
    depuis: ["en_attente_client"],
    vers: "en_cours",
    evenement: "accepted",
    impossible: (l) => `Le devis ne peut pas être accepté : la demande est « ${l} ».`,
  },
  mettre_en_cours: {
    depuis: ["nouvelle"],
    vers: "en_cours",
    evenement: "in_progress",
    impossible: (l) => `La demande « ${l} » ne peut pas être mise en cours.`,
  },
  refuser: {
    depuis: OUVERT,
    vers: "refusee",
    evenement: "declined",
    impossible: (l) => `La demande « ${l} » est close : elle ne peut plus être refusée.`,
  },
  livrer: {
    depuis: OUVERT,
    vers: "livree",
    evenement: "delivered",
    impossible: (l) => `La demande « ${l} » est close : elle ne peut plus être livrée.`,
  },
  annuler: {
    depuis: OUVERT,
    vers: "annulee",
    evenement: "cancelled",
    impossible: (l) => `La demande « ${l} » est close : elle ne peut plus être annulée.`,
  },
  marquer_payee: {
    depuis: [...OUVERT, "livree"],
    vers: null,
    evenement: "paid",
    impossible: (l) => `Le règlement ne peut pas être enregistré : la demande « ${l} » a été close.`,
  },
  note: {
    depuis: [...OUVERT, "livree", "annulee", "refusee"],
    vers: null,
    evenement: "note",
    impossible: () => "La note n’a pas pu être ajoutée.",
  },
};

function transitionAutorisee(action: Action, statut: Statut): boolean {
  return TRANSITIONS[action].depuis.includes(statut);
}

type Valeurs = Record<string, unknown>;

/**
 * Valeurs avant et apres l'action.
 *
 * Les deux sont calculees ensemble, et la precedente sert aussi a annuler
 * l'ecriture si l'evenement de suivi echoue ensuite. On ne separe jamais les
 * deux : c'est ce qui garantit qu'un etat et son evenement finissent toujours
 * d'accord.
 */
function valeursPour(
  charge: ActionCharge,
  demande: LigneDemande,
  maintenant: string,
): { avant: Valeurs; apres: Valeurs } {
  const { vers } = TRANSITIONS[charge.action];
  const etat: Valeurs = { status: demande.status };
  const cible: Valeurs = {};

  switch (charge.action) {
    case "chiffrer":
      etat.quoted_price_cents = demande.quoted_price_cents;
      etat.due_at = demande.due_at;
      cible.quoted_price_cents = charge.montant_cents;
      if (charge.echeance) cible.due_at = charge.echeance;
      break;
    case "marquer_payee":
      etat.is_paid = false;
      etat.paid_at = null;
      cible.is_paid = true;
      cible.paid_at = maintenant;
      break;
    case "note":
      // Une note ne touche pas la demande : rien a reecrire, l'evenement
      // suffit. Le reecrire gonflerait `updated_at` pour rien.
      return { avant: {}, apres: {} };
    default:
      break;
  }

  if (vers && vers !== demande.status) cible.status = vers;
  return { avant: etat, apres: cible };
}

/** Texte de l'evenement : ce que l'historique retient de l'action. */
function detailPour(charge: ActionCharge, demande: LigneDemande): string | null {
  switch (charge.action) {
    case "chiffrer": {
      const prix = decrirePrix(charge.montant_cents, demande.currency);
      const echeance = charge.echeance ? formaterDate(charge.echeance) : null;
      return echeance
        ? `Devis de ${prix.libelle}, à régler avant le ${echeance}.`
        : `Devis de ${prix.libelle}.`;
    }
    case "accepter":
      return "Devis accepté.";
    case "mettre_en_cours":
      return "Traitement démarré.";
    case "refuser":
      return charge.motif;
    case "livrer":
      return "Prestation livrée.";
    case "annuler":
      return charge.motif ?? "Demande annulée.";
    case "marquer_payee": {
      const prix = decrirePrix(demande.quoted_price_cents, demande.currency);
      return prix.gratuite ? "Règlement enregistré." : `Règlement de ${prix.libelle} enregistré.`;
    }
    case "note":
      return charge.texte;
  }
}

export type ResultatAction =
  | { ok: true; demandes: LigneDemande[] }
  | { ok: false; statut: 404 | 409 | 503; message: string; ids: string[] };

type Refus = { id: string; message: string };

/**
 * Verifie qu'une demande peut etre livree, en appelant la regle de la base.
 *
 * `agency_demande_peut_etre_cloturee` est informative : elle ne bloque rien
 * d'elle-meme et ne protege d'aucun appel direct. C'est donc ici qu'on l'appelle
 * et qu'on respecte sa reponse, pour qu'une demande payante non encaissee ne
 * sorte pas du traitement en etant classee livree.
 */
async function cloturable(
  supabase: SupabaseClient,
  demande: LigneDemande,
): Promise<{ ok: true } | { ok: false; message: string }> {
  const { data, error } = await supabase.rpc("agency_demande_peut_etre_cloturee", {
    p_request_id: demande.id,
  });
  if (error) {
    console.error("[mgs-agence] Regle de clôture illisible.", error.message);
    return { ok: false, message: "Service momentanément indisponible." };
  }
  if (data === true) return { ok: true };

  const prix = decrirePrix(demande.quoted_price_cents, demande.currency);
  if (!prix.gratuite && !demande.is_paid) {
    return {
      ok: false,
      message: `Le règlement de ${prix.libelle} n’est pas encore enregistré : une demande payante ne peut être livrée qu’une fois encaissée.`,
    };
  }
  return { ok: false, message: "La demande ne peut pas être livrée dans son état actuel." };
}

type Chargement =
  | { ok: true; demandes: LigneDemande[]; invisibles: string[] }
  | { ok: false };

/**
 * Charge un lot de demandes, borne a la portee de l'agent.
 *
 * Une demande qui n'est pas dans la portee n'est pas « introuvable » pour une
 * raison technique : elle n'existe pas pour cet appelant, et la reponse est
 * la meme que pour un identifiant fabrique. C'est ce qui evite de divulguer
 * l'existence d'une demande d'un autre espace.
 */
async function chargerDemandes(
  supabase: SupabaseClient,
  agent: Agent,
  ids: string[],
): Promise<Chargement> {
  const { data, error } = await supabase
    .from("agency_requests")
    .select(COLONNES_DEMANDE)
    .in("id", ids);
  if (error) {
    console.error("[mgs-agence] Lecture des demandes impossible.", error.message);
    return { ok: false };
  }

  const lignes = (data ?? []) as unknown as LigneDemande[];
  const visibles = agent.portee
    ? lignes.filter((demande) => agent.portee?.includes(demande.tenant_id))
    : lignes;
  return {
    ok: true,
    demandes: visibles,
    invisibles: lignes.filter((demande) => !visibles.includes(demande)).map((demande) => demande.id),
  };
}

/**
 * Une demande et le nom de son espace et de sa boutique.
 *
 * Le nom vient apres, et son absence ne fait pas echouer la lecture : une
 * demande dont la boutique a disparu du tableau reste consultable, avec son
 * identifiant, ce qui vaut mieux qu'une fiche introuvable.
 */
export async function chargerDemandeAgent(
  agent: Agent,
  id: string,
): Promise<
  | { ok: true; demande: LigneDemande; libelles: { espace: string | null; site: string | null } }
  | { ok: false; statut: 404 | 503; message: string }
> {
  const chargement = await chargerDemandes(agent.supabase, agent, [id]);
  if (!chargement.ok) {
    return { ok: false, statut: 503, message: "Service momentanément indisponible." };
  }
  const demande = chargement.demandes[0];
  if (!demande) return { ok: false, statut: 404, message: "Demande introuvable." };

  const { data: espace } = await agent.supabase
    .from("tenants")
    .select("slug,name")
    .eq("id", demande.tenant_id)
    .maybeSingle();
  let nomSite: string | null = null;
  if (demande.site_id) {
    const { data: site } = await agent.supabase
      .from("sites")
      .select("name")
      .eq("id", demande.site_id)
      .maybeSingle();
    nomSite = site?.name ?? null;
  }

  return {
    ok: true,
    demande,
    libelles: { espace: espace?.name || espace?.slug || null, site: nomSite },
  };
}

/**
 * Applique une action d'agent a un lot de demandes.
 *
 * Le lot est valide entierement avant d'etre ecrit : si une seule demande est
 * hors sequence, rien n'est modifie et l'agent recoit la liste de ce qui
 * bloque. Un traitement de lot dont la moitie reussit et l'autre non laisse
 * un dossier a moitie fait, sans rien dire.
 */
export async function appliquerActions(
  agent: Agent,
  charge: ActionCharge,
  ids: string[],
): Promise<ResultatAction> {
  const uniques = [...new Set(ids)];
  const { supabase } = agent;

  const chargement = await chargerDemandes(supabase, agent, uniques);
  if (!chargement.ok) {
    return { ok: false, statut: 503, message: "Service momentanément indisponible.", ids: uniques };
  }

  const { demandes } = chargement;
  const invisibles = [
    ...chargement.invisibles,
    ...uniques.filter((id) => !demandes.some((demande) => demande.id === id)),
  ];
  if (invisibles.length > 0) {
    return { ok: false, statut: 404, message: "Demande introuvable.", ids: invisibles };
  }

  const refus: Refus[] = [];
  for (const demande of demandes) {
    const libelle = libelleStatut(demande.status, "agent");
    if (!transitionAutorisee(charge.action, demande.status)) {
      refus.push({ id: demande.id, message: TRANSITIONS[charge.action].impossible(libelle) });
      continue;
    }
    if (charge.action === "marquer_payee") {
      if (demande.is_paid) {
        refus.push({ id: demande.id, message: "Le règlement est déjà enregistré." });
        continue;
      }
      if (decrirePrix(demande.quoted_price_cents, demande.currency).gratuite) {
        refus.push({ id: demande.id, message: "Cette demande est gratuite : il n’y a rien à encaisser." });
        continue;
      }
    }
  }

  if (charge.action === "livrer" && refus.length === 0) {
    const verifications = await Promise.all(demandes.map((demande) => cloturable(supabase, demande)));
    verifications.forEach((verification, index) => {
      if (!verification.ok) refus.push({ id: demandes[index].id, message: verification.message });
    });
  }

  if (refus.length > 0) {
    return {
      ok: false,
      statut: 409,
      message:
        refus.length === 1
          ? refus[0].message
          : `${refus.length} demandes ne peuvent pas passer par cette action : ${refus[0].message}`,
      ids: refus.map((entree) => entree.id),
    };
  }

  const maintenant = new Date().toISOString();
  const maj: LigneDemande[] = [];

  for (const demande of demandes) {
    const detail = detailPour(charge, demande);
    const { avant, apres } = valeursPour(charge, demande, maintenant);

    let enregistree: LigneDemande | null = demande;
    if (Object.keys(apres).length > 0) {
      // La mise a jour est conditionnee a l'etat observe : si un autre agent a
      // change la demande entre-temps, aucune ligne n'est touchee et on le
      // dit, plutot que d'ecraser son travail.
      let requete = supabase
        .from("agency_requests")
        .update(apres)
        .eq("id", demande.id)
        .eq("status", demande.status)
        .select(COLONNES_DEMANDE);
      if (charge.action === "marquer_payee") {
        requete = requete.eq("is_paid", false);
      }
      const { data, error } = await requete.maybeSingle();
      if (error) {
        console.error("[mgs-agence] Mise à jour de la demande impossible.", error.message);
        return {
          ok: false,
          statut: 503,
          message: "La demande n’a pas pu être modifiée.",
          ids: [demande.id],
        };
      }
      if (!data) {
        return {
          ok: false,
          statut: 409,
          message: "La demande a été modifiée entre-temps. Rechargez-la avant de réessayer.",
          ids: [demande.id],
        };
      }
      enregistree = data as unknown as LigneDemande;
    }

    const { error: erreurEvenement } = await supabase.from("agency_request_events").insert({
      request_id: demande.id,
      actor_type: "agent",
      actor_id: agent.userId,
      actor_label: agent.libelle,
      event_type: TRANSITIONS[charge.action].evenement,
      detail,
    });

    if (erreurEvenement) {
      // L'etat a change mais l'historique n'a pas suivi : on remet la demande
      // a sa valeur precedente plutot que de laisser un dossier qui pretend
      // qu'une action a eu lieu. Le journal reste intact, on n'y touche pas.
      if (Object.keys(avant).length > 0) {
        const { error: erreurRetour } = await supabase
          .from("agency_requests")
          .update(avant)
          .eq("id", demande.id);
        if (erreurRetour) {
          console.error("[mgs-agence] Demande non restaurée après échec du suivi.", {
            demande: demande.id,
            erreur: erreurRetour.message,
          });
        }
      }
      console.error("[mgs-agence] Evénement de suivi non écrit.", erreurEvenement.message);
      return {
        ok: false,
        statut: 503,
        message: "Le suivi de la demande n’a pas pu être écrit : l’action a été annulée.",
        ids: [demande.id],
      };
    }

    maj.push(enregistree);
  }

  return { ok: true, demandes: maj };
}
