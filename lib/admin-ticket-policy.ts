/**
 * Regles partagees de la file support : roles actifs autorises et donnees
 * minimales conservees dans l'audit des tickets.
 */
import {
  estNiveauAdministration,
  roleAutorisePermission,
} from "./permissions-administration.ts";

export const ROLES_AUTORISES_ATTRIBUTION_TICKET = [
  "owner",
  "administrator",
  "support",
] as const;

export const STATUTS_TICKET_SUPPRIMABLES_PAR_SUPPORT = [
  "ouvert",
  "en_cours",
] as const;

export function roleAutoriseAttributionTicket(role: unknown): boolean {
  return typeof role === "string" &&
    ROLES_AUTORISES_ATTRIBUTION_TICKET.some((autorise) => autorise === role);
}

export function ticketSupprimableParSupport(status: unknown): boolean {
  return typeof status === "string" &&
    STATUTS_TICKET_SUPPRIMABLES_PAR_SUPPORT.some((autorise) => autorise === status);
}

export function instantaneAuditTicket(ticket: {
  status?: unknown;
  priority?: unknown;
  assigned_to?: unknown;
  archived_at?: unknown;
}) {
  return {
    status: ticket.status,
    priority: ticket.priority,
    assigned_to: ticket.assigned_to,
    archived_at: ticket.archived_at,
  };
}

/**
 * Instantane d'audit d'une demande de devis vitrine.
 *
 * Le nom et le message du demandeur sont des donnees personnelles : le
 * journal ne conserve que l'etat du dossier, comme pour le ticket. La
 * suppression d'une demande laisse donc dans le registre l'etat dans lequel
 * elle est partie, sans recopier son contenu.
 */
export function instantaneAuditDemande(demande: {
  status?: unknown;
  archived_at?: unknown;
}) {
  return {
    status: demande.status,
    archived_at: demande.archived_at,
  };
}

/**
 * La suppression d'une demande suit la meme porte que le reste du support :
 * il faut `support.manage`. Une demande convertie ou transferee porte la trace
 * d'un dossier agence, donc l'archivage remplace la suppression pour tout le
 * monde — l'API applique deja cette regle.
 */
export function roleAutoriseSuppressionDevis(
  role: unknown,
  devis: { status: string },
): boolean {
  if (!estNiveauAdministration(role) || !roleAutorisePermission(role, "support.manage")) {
    return false;
  }
  return devis.status !== "converti" && devis.status !== "transfere_agence";
}

/**
 * Un ticket se supprime avec `support.manage`; le role support ne peut retirer
 * que les tickets encore au travail, comme la route DELETE le verifie.
 */
export function roleAutoriseSuppressionTicket(
  role: unknown,
  ticket: { status: string },
): boolean {
  if (!estNiveauAdministration(role) || !roleAutorisePermission(role, "support.manage")) {
    return false;
  }
  if (role === "support") return ticketSupprimableParSupport(ticket.status);
  return true;
}
