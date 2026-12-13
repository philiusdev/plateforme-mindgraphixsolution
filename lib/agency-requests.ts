import { NextResponse } from "next/server";

import {
  decrireStatut,
  decrireStatutAgent,
  decrirePrix as decrirePrixContrat,
  type CodeStatutDemande,
  type LigneDemande as LigneDemandeContrat,
  type LigneEvenement as LigneEvenementContrat,
} from "@/lib/agency-shared-contract";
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

/** Reponse d'un client a un devis : `accepte` ou `refuse`. */
export type ReponseClient = "accepte" | "refuse";

export type ResultatReponseClient =
  | { ok: true; demande: LigneDemandeContrat }
  | { ok: false; statut: 503; message: string };
