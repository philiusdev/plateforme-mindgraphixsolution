import { NextResponse } from "next/server";

import {
  STATUTS_TERMINAUX_DEMANDE,
  decrireEvenement,
  decrireStatut,
  decrireStatutAgent,
  decrirePrix as decrirePrixContrat,
  type CodeStatutDemande,
  type LigneDemande as LigneDemandeContrat,
  type LigneEvenement as LigneEvenementContrat,
} from "@/lib/agency-shared-contract";
import {
  type ActionCharge,
} from "@/lib/agency-validation";
import type { PermissionAdministration } from "@/lib/permissions-administration";

/**
 * Presentation des demandes de prestation pour la console.
 *
 * Le metier d'ecriture (garde d'espace, transitions, lectures en base) est
 * desormais porte par `mgs-vps` : routes admin relaiees par `proxyAdmin`
 * (`/v1/admin/agency/requests`) et routes site par `proxySite`. Les fonctions
 * d'ecriture historiques de ce module ne lisent donc plus aucune base : elles
 * refusent explicitement (`503`), jamais un faux succes ni un faux statut.
 * Seules la presentation pure (prix, libelles, fiche agent) est conservee,
 * pour les ecrans et les tests qui la consomment sans acces donnees.
 *
 * Une demande gratuite ne s'affiche jamais avec un montant nul : la decision
 * gratuit / chiffre / pas encore chiffre vient de `agency-shared-contract`.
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
};

type Acces =
  | { agent: Agent; reponse: null }
  | { agent: null; reponse: NextResponse };

/** Refus explicite commun aux anciennes ecritures de ce module. */
const MESSAGE_NON_PORTE =
  "Le métier des demandes d’agence n’est plus porté par cette console : " +
  "passez par /api/admin/agency/requests (relais mgs-vps). Aucune demande n’a été modifiée.";

export async function exigerEspaceAdmin(
  _request: Request,
  _permission: PermissionAdministration,
): Promise<Acces> {
  return {
    agent: null,
    reponse: NextResponse.json(
      {
        error: "L’accès historique à l’espace d’administration des demandes est retiré.",
        code: "AGENCE_METIER_NON_PORTE",
        detail: MESSAGE_NON_PORTE,
      },
      { status: 503, headers: { "Cache-Control": "no-store, private" } },
    ),
  };
}

export type ResultatAction =
  | { ok: true; demandes: LigneDemande[] }
  | { ok: false; statut: 503; message: string; ids: string[] };

export async function chargerDemandeAgent(
  _agent: Agent,
  _id: string,
): Promise<
  | { ok: true; demande: LigneDemande; libelles: { espace: string | null; site: string | null } }
  | { ok: false; statut: 503; message: string }
> {
  return { ok: false, statut: 503, message: MESSAGE_NON_PORTE };
}

export async function appliquerActions(
  _agent: Agent,
  _charge: ActionCharge,
  ids: string[],
): Promise<ResultatAction> {
  return { ok: false, statut: 503, message: MESSAGE_NON_PORTE, ids: [...new Set(ids)] };
}

/** Reponse d'un client a un devis : `accepte` ou `refuse`. */
export type ReponseClient = "accepte" | "refuse";

export type ResultatReponseClient =
  | { ok: true; demande: LigneDemandeContrat }
  | { ok: false; statut: 503; message: string };

export async function appliquerReponseClient(
  _clientIgnore: unknown,
  _tenantId: string,
  _siteId: string,
  _id: string,
  _reponse: ReponseClient,
  _motif: string | null,
): Promise<ResultatReponseClient> {
  return {
    ok: false,
    statut: 503,
    message:
      "La réponse du client à un devis passe par POST /api/v1/agency/requests/[id]/reponse " +
      "sur mgs-vps. Aucune réponse n’a été enregistrée ici.",
  };
}
