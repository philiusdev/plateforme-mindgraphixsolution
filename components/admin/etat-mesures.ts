import type { Mesures } from "./contrat";

type MesuresEtat = Pick<Mesures, "unreachable_sites" | "open_leads" | "open_tickets">;

export function mesuresEtatPlateformeDisponibles(
  mesures: MesuresEtat | null,
  voirSites: boolean,
  voirSupport: boolean,
): boolean {
  return mesures !== null &&
    (!voirSites || mesures.unreachable_sites !== null) &&
    (!voirSupport || (mesures.open_tickets !== null && mesures.open_leads !== null));
}
