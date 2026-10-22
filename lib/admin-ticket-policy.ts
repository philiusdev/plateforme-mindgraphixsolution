/**
 * Regles partagees de la file support : roles actifs autorises et donnees
 * minimales conservees dans l'audit des tickets.
 */
export const ROLES_AUTORISES_ATTRIBUTION_TICKET = [
  "owner",
  "administrator",
  "support",
] as const;

export function roleAutoriseAttributionTicket(role: unknown): boolean {
  return typeof role === "string" &&
    ROLES_AUTORISES_ATTRIBUTION_TICKET.some((autorise) => autorise === role);
}

export function instantaneAuditTicket(ticket: {
  status?: unknown;
  priority?: unknown;
  assigned_to?: unknown;
}) {
  return {
    status: ticket.status,
    priority: ticket.priority,
    assigned_to: ticket.assigned_to,
  };
}
