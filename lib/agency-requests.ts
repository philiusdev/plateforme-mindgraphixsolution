import { createClient, type SupabaseClient } from "@supabase/supabase-js";
import { NextResponse } from "next/server";

import {
  COLONNES_ABONNEMENT_ET_PLAN,
  COLONNES_DEMANDE,
  COLONNES_DEMANDE_AGENT,
  STATUTS_TERMINAUX_DEMANDE,
  decrireEvenement,
  decrireStatut,
  decrireStatutAgent,
  estPrestationCouverte,
  formaterDate,
  decrirePrix as decrirePrixContrat,
  type CodeStatutDemande,
  type CodeTypeActeur,
  type CodeTypeEvenement,
  type LigneAbonnement,
  type LigneDemande as LigneDemandeContrat,
  type LigneEvenement as LigneEvenementContrat,
} from "@/lib/agency-shared-contract";
import {
  type Action,
  type ActionCharge,
} from "@/lib/agency-validation";
import { reponseOrigineRefusee, verifierOrigineMutation } from "@/lib/admin-origines";
import {
  roleAdministrationPlateforme,
  verifierActiviteAdmin,
  verifierVerrouillageAdmin,
} from "@/lib/platform-admin-auth";
import { roleAutorisePermission, type PermissionAdministration } from "@/lib/permissions-administration";
import { verifierLimiteAdmin, PROFIL_MODEREE } from "@/lib/rate-limit-admin-http";
import { filtrerDemandesSelonPortee } from "@/lib/agency-portee";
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
 *  - une prestation couverte par la formule souscrite ne peut pas etre chiffree.
 *    Une demande incluse dans l'abonnement s'affiche « Inclus dans votre
 *    abonnement » au client et part en base avec `quoted_price_cents = 0` ;
 *    sans cette regle, l'agent pouvait chiffrer cette meme demande et faire
 *    payer une prestation qu'on venait d'annoncer incluse. C'est un ecart entre
 *    ce qu'on annonce et ce qu'on facture, donc une promesse non tenue, et
 *    l'agent ne voit rien qui l'en empeche a l'ecran. La regle appliquee est
 *    celle du contrat, stricte : la formule souscrite doit etre celle qui porte
 *    la prestation, sur un abonnement en cours.
 *
 * ---------------------------------------------------------------------------
 * CE QUE CE FICHIER NE REDIT PLUS
 * ---------------------------------------------------------------------------
 * Le vocabulaire et la mise en forme viennent de `agency-shared-contract` :
 * statuts, nature des evenements, acteurs, montant formate, date formatee,
 * colonnes lues. Ce fichier garde le metier — transitions, actions, portee des
 * agents — et deux formes de reponse propres a l'ecran de l'agence :
 *
 *  - `COLONNES_DEMANDE_AGENT` plutot que `COLONNES_DEMANDE`, parce que la
 *    file de travail doit rester lisible sur une base sans la migration
 *    202609290017 ;
 *  - `Prix`, qui garde le champ `gratuite` que l'agent lit, alors que la
 *    presentation publique parle `gratuit`. Les DEUX mots viennent du contrat :
 *    c'est la decision — gratuit, pas chiffre, ou pas encore chiffre — qui est
 *    centralisee, pas la maniere de la nommer dans chaque reponse.
 *
 * L'historique, lui, n'est plus lu ici : `lireEvenements` est dans
 * `agency-service-couche`, avec les autres lectures. Les routes publiques
 * l'appellent sans charger ce fichier, et donc sans charger `supabase/server`,
 * `platform-admin-auth` et le reste du metier agent.
 *
 * ---------------------------------------------------------------------------
 * OUI, LES TRANSITIONS SONT AUDITEES — MAIS PAR LEUR PROPRE JOURNAL
 * ---------------------------------------------------------------------------
 * Les ecritures de la console passent toutes par
 * `public.journaliser_action` (`admin_audit_log`). Une transition de demande
 * n'y est PAS ecrite, et ce n'est pas un oubli : c'est deja la trace
 * `agency_request_events` que `appliquerActions` ecrit dans la meme transaction
 * que la demande, avec l'evenement, son acteur, son libelle et son detail.
 *
 * Doubler l'ecriture serait un recul, pas une surete. Le chemin partage
 * (`app/api/v1/agency/...`) passe par le meme `appliquerActions`, donc un
 * journal de console y attribuerait la transition au client qui la demande au
 * lieu de l'administrateur qui la decide : l'acteur serait faux dans la
 * colonne dont c'est la seule raison d'exister. Et la trace perdrait sa
 * garantie principale, celle d'etre inseparable de l'ecriture qu'elle
 * decrit — un evenement rattache a un etat qui n'a pas bouge, ou l'inverse.
 *
 * Le journal de console garde ce qui n'a pas d'historique : la configuration de
 * l'agence, son catalogue et son ordre d'affichage, que rien d'autre ne
 * retrace. Les demandes, elles, ont deja le leur.
 */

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
  status: CodeStatutDemande;
  quoted_price_cents: number | null;
  currency: string;
  is_paid: boolean;
  due_at: string | null;
  paid_at: string | null;
  site_creation_purchase: boolean;
  formation_initiale_incluse: boolean;
  created_at: string;
  updated_at: string;
  archived_at?: string | null;
  service: ServiceLie | ServiceLie[] | null;
};

/** Ligne d'evenement de suivi, telle que `COLONNES_EVENEMENT` la rend. */
export type LigneEvenement = LigneEvenementContrat;

/**
 * Libelle d'un statut, vu par l'un ou l'autre public.
 *
 * Les deux jeux de mots sont dans le contrat ; cette fonction n'est plus qu'un
 * aiguillage. Elle reste exportee parce que quatre endroits du metier agent
 * demandent « le libelle de ce statut », et qu'ils ne doivent pas avoir a choisir
 * eux-memes quelle vue employer.
 */
export function libelleStatut(statut: CodeStatutDemande, vue: "client" | "agent"): string {
  return vue === "client" ? decrireStatut(statut) : decrireStatutAgent(statut);
}

export type Prix = {
  gratuite: boolean;
  montant_cents: number | null;
  devise: string;
  libelle: string;
  /** Vrai tant qu'aucun devis n'est sorti : ni gratuit, ni payable encore. */
  devis_en_attente: boolean;
};

/**
 * Prix d'une demande, dans la forme que lit l'agent.
 *
 * La decision vient du contrat : gratuit, chiffre, ou pas encore chiffre. Ce
 * que la fonction ajoute, c'est le seul champ que la file de l'agent attend —
 * `gratuite` — et la translation de `gratuit`, plus la separation explicite
 * entre « gratuit » et « pas encore chiffre ».
 *
 * `devis_en_attente` existe pour une raison de fond, pas de confort : une
 * demande payante dont le devis n'est pas sorti ne peut etre ni livree, ni
 * reglee, et surtout pas presentee comme « Inclus ». La confondre avec une
 * demande gratuite revenait a dire a l'agent qu'il pouvait livrer sans avoir
 * ete paye — et l'ecran le lui disait explicitement.
 *
 * La gratuitete vient de la PRESTATION, pas du montant : c'est `is_free` qui
 * dit si la prestation est gratuite. Un montant nul sur une prestation payante
 * veut dire « pas encore chiffre », jamais « gratuit ».
 */
export function prixDemande(demande: LigneDemande): Prix {
  const service = serviceLie(demande.service);
  const affiche = decrirePrixContrat({
    montant_cents: demande.quoted_price_cents,
    gratuit: service?.is_free === true,
    devise: demande.currency,
  });
  return {
    gratuite: affiche.gratuit,
    montant_cents: affiche.montant_cents,
    devise: affiche.devise,
    libelle: affiche.libelle,
    devis_en_attente: affiche.etat === "devis_en_attente",
  };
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
    prix: prixDemande(demande),
    is_paid: demande.is_paid,
    site_creation_purchase: demande.site_creation_purchase,
    formation_initiale_incluse: demande.formation_initiale_incluse,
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
      !STATUTS_TERMINAUX_DEMANDE.includes(demande.status) &&
      (prixDemande(demande).gratuite || demande.is_paid),
    created_at: demande.created_at,
    updated_at: demande.updated_at,
    archived_at: demande.archived_at ?? null,
    evenements: evenements.map((evenement) => ({
      id: evenement.id,
      event_type: evenement.event_type,
      event_label: decrireEvenement(evenement.event_type),
      actor_type: evenement.actor_type,
      actor_label: evenement.actor_label,
      detail: evenement.detail,
      created_at: evenement.created_at,
    })),
  };
}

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
export async function exigerEspaceAdmin(
  request: Request,
  permission: PermissionAdministration,
): Promise<Acces> {
  const origine = verifierOrigineMutation(request);
  if (!origine.autorise) {
    return { agent: null, reponse: reponseOrigineRefusee(origine.motif) };
  }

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

  const reponseActivite = await verifierActiviteAdmin(request, session.email);
  if (reponseActivite) return { agent: null, reponse: reponseActivite };

  let rolePlateforme;
  try {
    rolePlateforme = await roleAdministrationPlateforme(session.supabase, session.email);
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

  if (rolePlateforme) {
    if (!roleAutorisePermission(rolePlateforme, permission)) {
      return {
        agent: null,
        reponse: NextResponse.json({ error: "Droits insuffisants pour cette opération." }, { status: 403 }),
      };
    }
    const reponseVerrouillage = await verifierVerrouillageAdmin(session.email);
    if (reponseVerrouillage) return { agent: null, reponse: reponseVerrouillage };
    const reponseDebit = verifierLimiteAdmin(PROFIL_MODEREE, "agence-console", request, session.email);
    if (reponseDebit) return { agent: null, reponse: reponseDebit };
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

  const reponseVerrouillage = await verifierVerrouillageAdmin(session.email);
  if (reponseVerrouillage) return { agent: null, reponse: reponseVerrouillage };

  const reponseDebit = verifierLimiteAdmin(PROFIL_MODEREE, "agence-console", request, session.email);
  if (reponseDebit) return { agent: null, reponse: reponseDebit };

  return { agent: { ...base, portee }, reponse: null };
}

/* ------------------------------------------------------------------------- *
 * Transitions
 * ------------------------------------------------------------------------- */

type Transition = {
  /** Etats depuis lesquels l'action est possible. */
  depuis: readonly CodeStatutDemande[];
  /** Etat d'arrivee, ou `null` si l'action ne change pas l'etat. */
  vers: CodeStatutDemande | null;
  evenement: CodeTypeEvenement;
  /** Explication lue par l'agent quand la transition est refusee. */
  impossible: (libelleStatutCourant: string) => string;
};

const OUVERT: readonly CodeStatutDemande[] = ["nouvelle", "en_cours", "en_attente_client"];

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

function transitionAutorisee(action: Action, statut: CodeStatutDemande): boolean {
  return TRANSITIONS[action].depuis.includes(statut);
}

type Valeurs = Record<string, unknown>;

/** Valeurs avant et apres une ecriture, l'une servant a annuler l'autre. */
type ValeursStatut = { avant: Valeurs; apres: Valeurs };

/** Ce qu'une transition doit connaitre de la demande : son etat observe. */
type DemandeTransition = { id: string; status: CodeStatutDemande };

/**
 * Valeurs avant et apres d'une transition qui ne touche que le statut.
 *
 * C'est le cas de `accepter`, `refuser`, `mettre_en_cours`, `livrer` et
 * `annuler` — et c'est aussi le cas de la reponse d'un client a un devis. Ces
 * actions ne changent ni le prix, ni l'echeance, ni le reglement : elles
 * changent l'etat du dossier, et rien d'autre.
 *
 * L'ecrire ici, et non dans chaque action, evite qu'une meme transition se
 * comporte d'une facon cote agent et d'une autre cote client : deux chemins qui
 * aboutissent au meme statut doivent aussiannuler au meme etat.
 */
function valeursDeStatut(action: Action, demande: DemandeTransition): ValeursStatut {
  const { vers } = TRANSITIONS[action];
  return {
    avant: { status: demande.status },
    apres: vers && vers !== demande.status ? { status: vers } : {},
  };
}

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
): ValeursStatut {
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

  // Le changement d'etat lui-meme vient de `valeursDeStatut`, que la reponse d'un
  // client appelle aussi : il n'est donc decide qu'une fois. Les valeurs propres a
  // l'action s'ajoutent par-dessus, et jamais ne remplacent le statut.
  const statut = valeursDeStatut(charge.action, demande);
  return { avant: { ...statut.avant, ...etat }, apres: { ...statut.apres, ...cible } };
}

/** Texte de l'evenement : ce que l'historique retient de l'action. */
function detailPour(charge: ActionCharge, demande: LigneDemande): string | null {
  switch (charge.action) {
    case "chiffrer": {
      const libelle = decrirePrixContrat({
        montant_cents: charge.montant_cents,
        devise: demande.currency,
      }).libelle;
      const echeance = charge.echeance ? formaterDate(charge.echeance) : null;
      return echeance
        ? `Devis de ${libelle}, à régler avant le ${echeance}.`
        : `Devis de ${libelle}.`;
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
      const prix = prixDemande(demande);
      return prix.gratuite ? "Règlement enregistré." : `Règlement de ${prix.libelle} enregistré.`;
    }
    case "note":
      return charge.texte;
  }
}

/** Qui agit, tel que le suivi l'enregistre. */
type Acteur = { type: CodeTypeActeur; id: string | null; libelle: string };

/**
 * Contrainte supplementaire sur la ligne, pour une action qui depend d'un
 * drapeau et pas seulement du statut.
 *
 * `marquer_payee` s'en sert : la ligne doit encore etre impayee au moment de
 * l'ecriture, sinon deux agents qui reglent en meme temps n'enregistreraient
 * qu'un paiement.
 */
type Controle = { colonne: "is_paid"; valeur: boolean };

/** Une transition a ecrire : son etat, son evenement de suivi, sa relecture. */
type Ecriture = ValeursStatut & {
  evenement: CodeTypeEvenement;
  detail: string | null;
  /**
   * Colonnes relues apres l'ecriture. Elles dependent du lecteur qui demande
   * l'ecriture, pas de l'ecriture elle-meme : l'agent relit la liste de la file
   * de travail, le client celle de la boutique.
   */
  colonnes: string;
  controles?: readonly Controle[];
};

/**
 * Pourquoi une ecriture a echoue, independamment du public qui la lit.
 *
 * La raison separee du message permet d'avoir un seul mecanisme d'ecriture et
 * deux tons : l'agent travaille sur un dossier qu'il rouvre, le client sur un
 * bouton qu'il vient d'appuyer.
 */
type EchecEcriture = "maj" | "concurrent" | "suivi";

type ResultatEcriture<TDemande> =
  | { ok: true; ligne: TDemande }
  | { ok: false; statut: 409 | 503; raison: EchecEcriture };

/**
 * Ecrit une transition et son evenement de suivi, ou n'ecrit rien.
 *
 * C'est le seul endroit du projet ou un changement de statut s'ecrit, quel que
 * soit sa source : action d'agent ou reponse d'un client. Les deux passent par
 * la meme table `TRANSITIONS`, la meme mise a jour conditionnee, le meme
 * evenement et le meme retour arriere, donc deux dossiers ne peuvent pas
 * decrire deux traitements differents pour un meme etat atteint.
 *
 * Trois echecs, et pas deux :
 *
 *  - la mise a jour echoue : rien n'a change, on le dit ;
 *  - la ligne a disparu ou son etat a change depuis la lecture : on ne touche
 *    rien et on rend la main, plutot que d'ecraser le travail d'un agent ou la
 *    reponse d'un autre client ;
 *  - l'evenement echoue apres une mise a jour reussie : c'est le seul cas
 *    partiellement applique, et c'est pourquoi le statut est remis a sa valeur
 *    precedente. Un dossier dont l'etat dit « accepte » et dont le suivi ne dit
 *    rien n'a pas de lecture juste : ni pour le client, ni pour l'agence. Le
 *    journal reste intact, on n'y touche pas.
 */
async function ecrireTransition<TDemande>(
  supabase: SupabaseClient,
  demande: DemandeTransition,
  acteur: Acteur,
  ecriture: Ecriture,
): Promise<ResultatEcriture<TDemande>> {
  const { avant, apres, evenement, detail, colonnes, controles } = ecriture;

  let relue: TDemande | null = null;
  if (Object.keys(apres).length > 0) {
    // La mise a jour est conditionnee a l'etat observe : si un autre agent a
    // change la demande entre-temps, aucune ligne n'est touchee et on le dit,
    // plutot que d'ecraser son travail.
    let requete = supabase
      .from("agency_requests")
      .update(apres)
      .eq("id", demande.id)
      .eq("status", demande.status)
      .select(colonnes);
    for (const controle of controles ?? []) {
      requete = requete.eq(controle.colonne, controle.valeur);
    }
    const { data, error } = await requete.maybeSingle();
    if (error) {
      console.error("[mgs-agence] Mise à jour de la demande impossible.", error.message);
      return { ok: false, statut: 503, raison: "maj" };
    }
    if (!data) return { ok: false, statut: 409, raison: "concurrent" };
    relue = data as unknown as TDemande;
  }

  const { error: erreurEvenement } = await supabase.from("agency_request_events").insert({
    request_id: demande.id,
    actor_type: acteur.type,
    actor_id: acteur.id,
    actor_label: acteur.libelle,
    event_type: evenement,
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
    console.error("[mgs-agence] Événement de suivi non écrit.", erreurEvenement.message);
    return { ok: false, statut: 503, raison: "suivi" };
  }

  // Une action qui ne touche pas l'etat — une note — relit la ligne qu'elle a
  // trouvee : la relire ne changerait rien et gonflerait `updated_at` pour rien.
  return { ok: true, ligne: relue ?? (demande as unknown as TDemande) };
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

  const prix = prixDemande(demande);
  if (prix.devis_en_attente) {
    return {
      ok: false,
      message:
        "Cette demande n’a pas encore de devis : chiffrez-la avant de la livrer. Une prestation payante livrée sans devis ne serait ni facturée, ni justifiable.",
    };
  }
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
    .select(COLONNES_DEMANDE_AGENT)
    .in("id", ids);
  if (error) {
    console.error("[mgs-agence] Lecture des demandes impossible.", error.message);
    return { ok: false };
  }

  const lignes = (data ?? []) as unknown as LigneDemande[];
  const visibles = filtrerDemandesSelonPortee(lignes, agent.portee ?? null);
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
 * Message de refus quand la formule de l'espace couvre deja la prestation.
 *
 * Il dit ce qui bloque et ce qu'il faut faire, parce que l'agent qui se voit
 * refuser une action qui aboutissait toujours cherchera une panne si on ne lui
 * dit pas que la demande etait incluse depuis le debut.
 */
const MESSAGE_PRESTATION_INCLUSE =
  "Cette prestation est incluse dans la formule souscrite par cet espace : elle ne peut pas être chiffrée. " +
  "Vérifiez l’abonnement avant de facturer.";

type Couverture =
  | { ok: true; couvertes: Set<string> }
  | { ok: false };

/**
 * Demandes du lot dont la prestation est couverte par la formule souscrite.
 *
 * La colonne `billing_plan_id` n'est pas dans `COLONNES_DEMANDE_AGENT` — cette
 * liste reste celle de la migration 202609290017 pour que la file de l'agent
 * demeure lisible sur une base ou la 202609290017 n'est pas passee. Elle est
 * donc relue ici, sur les seules prestations du lot.
 *
 * Les deux lectures sont en parallele : le lot etant petit, les faire l'une
 * apres l'autre coutait deux allers-retours pour une operation qui bloque une
 * facture.
 *
 * Les identifiants de prestation viennent des demandes, deja filtrees par la
 * portee de l'agent : on ne reapplique donc pas le filtre de catalogue
 * d'espace, qui servirait ici a cacher une prestation au lieu de la proteger.
 *
 * Deux echecs n'ont pas le meme sens :
 *
 *  - `billing_plan_id` illisible signifie une base pas a jour. La regle est
 *    alors neutralisee, avec un avertissement au journal : c'est la degradation
 *    deja assumee par la couche de lecture, et une migration en attente ne doit
 *    pas interdire de chiffrer quoi que ce soit.
 *  - un abonnement illisible, lui, signifie qu'on ne peut pas etablir la
 *    couverture. Autoriser la facture reviendrait a facturer au hasard, donc on
 *    echoue franchement : mieux vaut un 503 a l'agent qu'une facture que rien ne
 *    previent.
 */
async function couvertureDuLot(
  supabase: SupabaseClient,
  demandes: LigneDemande[],
  maintenant: string,
): Promise<Couverture> {
  const identifiantsPrestation = [
    ...new Set(
      demandes
        .map((demande) => demande.service_id)
        .filter((id): id is string => typeof id === "string" && id !== ""),
    ),
  ];
  if (identifiantsPrestation.length === 0) return { ok: true, couvertes: new Set() };

  const identifiantsEspace = [...new Set(demandes.map((demande) => demande.tenant_id))];

  const [prestations, abonnements] = await Promise.all([
    supabase
      .from("agency_services")
      .select("id,billing_plan_id")
      .in("id", identifiantsPrestation),
    supabase
      .from("billing_subscriptions")
      .select(COLONNES_ABONNEMENT_ET_PLAN)
      .in("tenant_id", identifiantsEspace),
  ]);

  if (prestations.error) {
    const basePasAJour = ["42P01", "42703", "PGRST204"].includes(prestations.error.code ?? "");
    console.warn(
      "[mgs-agence] Couverture par abonnement non verifiable, regle neutralisee.",
      prestations.error.code ?? "",
      prestations.error.message,
    );
    if (basePasAJour) return { ok: true, couvertes: new Set() };
    return { ok: false };
  }
  if (abonnements.error) {
    console.error("[mgs-agence] Abonnements illisibles.", abonnements.error.message);
    return { ok: false };
  }

  const formuleParPrestation = new Map<string, string | null>(
    ((prestations.data ?? []) as unknown as { id: string; billing_plan_id: string | null }[]).map(
      (prestation) => [prestation.id, prestation.billing_plan_id ?? null],
    ),
  );
  const abonnementParEspace = new Map<string, LigneAbonnement>(
    ((abonnements.data ?? []) as unknown as LigneAbonnement[]).map((abonnement) => [
      abonnement.tenant_id,
      abonnement,
    ]),
  );

  const couvertes = new Set<string>();
  for (const demande of demandes) {
    if (typeof demande.service_id !== "string" || demande.service_id === "") continue;
    const prestation = { billing_plan_id: formuleParPrestation.get(demande.service_id) ?? null };
    if (
      estPrestationCouverte(
        prestation,
        abonnementParEspace.get(demande.tenant_id) ?? null,
        maintenant,
      )
    ) {
      couvertes.add(demande.id);
    }
  }
  return { ok: true, couvertes };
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
      const prix = prixDemande(demande);
      if (prix.gratuite) {
        refus.push({ id: demande.id, message: "Cette demande est gratuite : il n’y a rien à encaisser." });
        continue;
      }
      // Sans devis, « marquer payée » n'aurait rien à enregistrer : l'agent
      // serait en train d'attester d'un règlement sur une prestation dont il
      // ignore le prix. C'est le cas que la confusion « Inclus » masquait.
      if (prix.devis_en_attente) {
        refus.push({
          id: demande.id,
          message: "Cette demande n’a pas encore de devis : chiffrez-la avant d’enregistrer un règlement.",
        });
        continue;
      }
    }
  }

  // Un seul instant pour toute l'operation : la couverture et l'ecriture doivent
  // se juger sur le meme abonnement, sinon une periode qui expire entre les deux
  // ferait diverger ce que l'agent a verifie et ce qu'il a enregistre.
  const maintenant = new Date().toISOString();

  if (charge.action === "chiffrer" && refus.length === 0) {
    const couverture = await couvertureDuLot(supabase, demandes, maintenant);
    if (!couverture.ok) {
      return {
        ok: false,
        statut: 503,
        message: "L’abonnement de cet espace est momentanément illisible : la facture n’a pas pu être vérifiée.",
        ids: uniques,
      };
    }
    for (const demande of demandes) {
      if (!couverture.couvertes.has(demande.id)) continue;
      refus.push({ id: demande.id, message: MESSAGE_PRESTATION_INCLUSE });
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

  const maj: LigneDemande[] = [];

  for (const demande of demandes) {
    const ecrit = await ecrireTransition<LigneDemande>(
      supabase,
      demande,
      { type: "agent", id: agent.userId, libelle: agent.libelle },
      {
        ...valeursPour(charge, demande, maintenant),
        evenement: TRANSITIONS[charge.action].evenement,
        detail: detailPour(charge, demande),
        colonnes: COLONNES_DEMANDE_AGENT,
        // Un reglement ne s'enregistre que sur une demande encore impayee.
        controles:
          charge.action === "marquer_payee" ? [{ colonne: "is_paid", valeur: false }] : undefined,
      },
    );
    if (!ecrit.ok) {
      return {
        ok: false,
        statut: ecrit.statut,
        message: MESSAGE_ACTION_AGENT[ecrit.raison],
        ids: [demande.id],
      };
    }
    maj.push(ecrit.ligne);
  }

  return { ok: true, demandes: maj };
}

/**
 * Messages d'echec d'une action d'agent, raison par raison.
 *
 * « La demande a ete modifiee entre-temps » n'est pas une panne : c'est un acces
 * concurrent, et l'agent doit recharger pour voir l'etat que l'autre a laisse.
 * C'est aussi pourquoi le suivi manquant se dit comme une action annulee : rien
 * n'a ete fait, et c'est vrai.
 */
const MESSAGE_ACTION_AGENT: Record<EchecEcriture, string> = {
  maj: "La demande n’a pas pu être modifiée.",
  concurrent: "La demande a été modifiée entre-temps. Rechargez-la avant de réessayer.",
  suivi: "Le suivi de la demande n’a pas pu être écrit : l’action a été annulée.",
};

/**
 * Messages d'echec d'une reponse de client, raison par raison.
 *
 * Meme mecanisme que pour l'agent, autre ton : le client n'a pas de dossier a
 * rouvrir, il a appuye sur un bouton. Un suivi qui n'a pas pu etre ecrit doit
 * donc dire que SA reponse n'a pas ete enregistree — c'est vrai, le statut a
 * ete remis — et non lui laisser croire qu'elle a ete prise en compte.
 */
const MESSAGE_REPONSE_CLIENT: Record<EchecEcriture, string> = {
  maj: "Votre réponse n’a pas pu être enregistrée. Réessayez dans un instant.",
  concurrent: "Cette demande vient d’être modifiée. Rechargez-la pour voir où elle en est.",
  suivi: "Le suivi de la demande n’a pas pu être écrit : votre réponse n’a pas été enregistrée.",
};

/** Reponse d'un client a un devis : `accepte` ou `refuse`. */
export type ReponseClient = "accepte" | "refuse";

/** Action d'agent a laquelle equivaut chaque reponse possible d'un client. */
const ACTION_REPONSE: Record<ReponseClient, Action> = {
  accepte: "accepter",
  refuse: "refuser",
};

export type ResultatReponseClient =
  | { ok: true; demande: LigneDemandeContrat }
  | { ok: false; statut: 404 | 409 | 503; message: string };

/**
 * Enregistre la reponse d'un client a une demande : il accepte le devis, ou il
 * le refuse.
 *
 * Un point l'en rapproche d'une action d'agent, et trois la separent.
 *
 * Ce qui l'en rapproche : la transition vient de `TRANSITIONS`, l'ecriture et
 * son retour arriere de `ecrireTransition`. Un client qui accepte et un agent qui
 * accepte pour lui aboutissent au meme statut et au meme evenement, donc personne
 * ne peut les distinguer dans le dossier — ce qui est bien le but.
 *
 * Ce qui la separe :
 *
 *  - la lecture porte sur l'espace ET sur la boutique. Une demande d'un autre
 *    espace, ou d'une autre boutique du meme espace, n'existe pas pour cet
 *    appelant : la reponse est la meme que pour un identifiant fabrique, parce
 *    qu'elle ne doit pas laisser deviner qu'une autre existe. La cle de site
 *    n'ouvre aucun acces au metier agent, c'est la seule porte possible ici ;
 *  - l'acteur enregistre est le client. `actor_id` reste `null`, parce qu'une cle
 *    de site identifie une boutique et non une personne, et `actor_label` prend
 *    le nom porte par la demande — dont la base garantit qu'il fait au moins un
 *    caractere et au plus cent vingt, la colonne l'exigeant aussi ;
 *  - le `detail` est le motif du client, tel qu'il l'a ecrit, ou rien. Aucune
 *    phrase d'agent ne vient le completer : « Devis accepte » ecrit par
 *    l'agence sur une reponse du client ne serait pas vrai.
 */
export async function appliquerReponseClient(
  supabase: SupabaseClient,
  tenantId: string,
  siteId: string,
  id: string,
  reponse: ReponseClient,
  motif: string | null,
): Promise<ResultatReponseClient> {
  const { data, error } = await supabase
    .from("agency_requests")
    .select(COLONNES_DEMANDE)
    .eq("id", id)
    .eq("tenant_id", tenantId)
    .eq("site_id", siteId)
    .maybeSingle();
  if (error) {
    console.error("[mgs-api] Demande illisible.", error.message);
    return {
      ok: false,
      statut: 503,
      message: "Votre demande est momentanément indisponible.",
    };
  }
  if (!data) return { ok: false, statut: 404, message: "Demande introuvable." };

  // La ligne est relue avec les colonnes de la boutique, et non avec celles de la
  // file de l'agent : cette route se serialise comme la liste des demandes du
  // client, donc c'est cette forme-ligne qui doit revenir.
  const demande = data as unknown as LigneDemandeContrat;

  const action = ACTION_REPONSE[reponse];
  const transition = TRANSITIONS[action];
  // Le refus se dit avec le libelle que le CLIENT lit pour cet etat, et non avec
  // celui de l'agent : « En attente du client » ne parle a personne du cote d'une
  // boutique. Le refus vient de la table, donc il ne peut pas dire autre chose que
  // ce qu'elle autorise.
  if (!transition.depuis.includes(demande.status)) {
    return {
      ok: false,
      statut: 409,
      message: transition.impossible(libelleStatut(demande.status, "client")),
    };
  }

  const ecrit = await ecrireTransition<LigneDemandeContrat>(
    supabase,
    demande,
    { type: "client", id: null, libelle: demande.requester_name },
    {
      ...valeursDeStatut(action, demande),
      evenement: transition.evenement,
      detail: motif,
      colonnes: COLONNES_DEMANDE,
    },
  );
  if (!ecrit.ok) {
    return { ok: false, statut: ecrit.statut, message: MESSAGE_REPONSE_CLIENT[ecrit.raison] };
  }

  return { ok: true, demande: ecrit.ligne };
}
