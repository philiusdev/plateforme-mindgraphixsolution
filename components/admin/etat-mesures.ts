import {
  lireAgregatsDevis,
  lireCompteurAttenteReponse,
  type Mesures,
} from "./contrat.ts";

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

/**
 * Toutes les mesures qui alimentent « A traiter » sont lisibles pour ce role.
 *
 * Une mesure sans permission n'est pas pertinente : elle ne bloque pas le
 * verdict. Les agregats facture de prestation sont relus defensivement
 * (champ absent = null) pour aligner ce verdict sur les cartes affichees.
 */
export function mesuresPrioritesLisibles(
  mesures: Mesures | null,
  voirSites: boolean,
  voirSupport: boolean,
  voirFacturation: boolean,
  voirAttenteReponse: boolean,
): boolean {
  if (mesures === null) return false;
  const agregats = lireAgregatsDevis(mesures);
  return (!voirSites ||
      (mesures.unreachable_sites !== null &&
        mesures.failed_operations !== null &&
        mesures.idle_sites !== null)) &&
    (!voirSupport || (mesures.open_tickets !== null && mesures.open_leads !== null)) &&
    (!voirFacturation ||
      (agregats.agency_invoices_unpaid_overdue_count !== null &&
        agregats.agency_invoices_unpaid_overdue_cents !== null)) &&
    (!voirAttenteReponse || lireCompteurAttenteReponse(mesures) !== null);
}
