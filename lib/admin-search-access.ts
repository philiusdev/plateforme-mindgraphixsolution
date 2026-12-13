/**
 * Autorisations des familles de la recherche globale.
 *
 * La route utilise une cle de service et contourne la RLS. Chaque famille
 * doit donc etre filtree avant la requete, pas seulement masque apres lecture.
 */
import {
  roleAutorisePermission,
  type PermissionAdministration,
} from "./permissions-administration.ts";
import type { NiveauAdministration } from "./niveaux-administration.ts";

export const FAMILLES_RECHERCHE = [
  "sites",
  "espaces",
  "activite",
  "devis",
  "tickets",
  "demandes",
  "factures",
] as const;

export type FamilleRecherche = (typeof FAMILLES_RECHERCHE)[number];

const PERMISSION_PAR_FAMILLE: Record<FamilleRecherche, PermissionAdministration> = {
  sites: "sites.view",
  espaces: "clients.view",
  activite: "analytics.view",
  devis: "support.view",
  tickets: "support.view",
  demandes: "agency.view",
  factures: "billing.view",
};

/** Retourne uniquement les familles que le role a le droit de consulter. */
export function famillesRechercheAutorisees(role: NiveauAdministration): FamilleRecherche[] {
  return FAMILLES_RECHERCHE.filter((famille) =>
    roleAutorisePermission(role, PERMISSION_PAR_FAMILLE[famille]),
  );
}

export function placeholderRechercheGlobale(_role?: NiveauAdministration | null): string {
  void _role;
  return "Rechercher…";
}
