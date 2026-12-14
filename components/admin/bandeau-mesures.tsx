/**
 * Le bandeau de mesures.
 *
 * ---------------------------------------------------------------------------
 * POURQUOI CE FICHIER
 * ---------------------------------------------------------------------------
 * Quatre mesures, quatre balises, quatre fois les memes regles : un libelle en
 * capitales, une valeur qu'il ne faut pas confondre avec une absence, et une
 * precision qui dit l'unite. C'etait ecrit dans l'ecran, au milieu du code de
 * chargement, et l'onglet de facturation en avait recopie une variante pour ses
 * abonnements. La tuile est donc une primitive d'interface — fournie, importee,
 * jamais reecrite ici — et ce module ne garde que la lecture des mesures.
 */

import { roleAutorisePermission } from "@/lib/permissions-administration";

import { lireAgregatsDevis, type Mesures } from "./contrat";

/** Au moins une mesure n'a pas pu etre comptee. */
export function mesuresIncompletes(
  mesures: Mesures | null,
  role: import("@/lib/niveaux-administration").NiveauAdministration,
): boolean {
  if (!mesures) return false;
  // Les agregats Argent/devis sont relus defensivement : champ absent ou
  // illisible = null, comme les cartes « — » de l'accueil qui les affichent.
  const agregats = lireAgregatsDevis(mesures);
  const visibles = [
    ...(roleAutorisePermission(role, "clients.view") ? [mesures.active_tenants] : []),
    ...(roleAutorisePermission(role, "sites.view")
      ? [mesures.total_sites, mesures.live_sites, mesures.unreachable_sites, mesures.idle_sites, mesures.failed_operations]
      : []),
    ...(roleAutorisePermission(role, "support.view") ? [mesures.open_leads, mesures.open_tickets] : []),
    ...(roleAutorisePermission(role, "billing.view")
      ? [agregats.agency_paid_revenue_cents, agregats.agency_invoices_unpaid_overdue_count, agregats.agency_invoices_unpaid_overdue_cents]
      : []),
    ...(roleAutorisePermission(role, "agency.view")
      ? [agregats.quotes_envoye_count, agregats.quotes_accepte_count, agregats.quotes_refuse_count]
      : []),
  ];
  return visibles.some((valeur) => valeur === null);
}
