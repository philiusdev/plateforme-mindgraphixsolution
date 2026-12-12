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

/** Ce que le placeholder de la recherche globale peut promettre, par famille. */
const LIBELLE_FAMILLE_RECHERCHE: Record<FamilleRecherche, string> = {
  sites: "un site",
  espaces: "un espace client",
  activite: "une activité client",
  devis: "une demande de devis",
  tickets: "un ticket",
  demandes: "une demande d’agence",
  factures: "une facture",
};

/**
 * Le placeholder ne promet que les familles autorisees au role : un support
 * ne voit jamais « une facture » dans le champ, puisque la route ne la
 * cherchera pas pour lui. Sans role connu (montage autonome), aucun nom de
 * famille n'est promis.
 */
export function placeholderRechercheGlobale(role?: NiveauAdministration | null): string {
  if (!role) return "Rechercher…";
  const familles = famillesRechercheAutorisees(role);
  if (familles.length === 0) return "Rechercher…";
  return `Rechercher ${familles.map((famille) => LIBELLE_FAMILLE_RECHERCHE[famille]).join(", ")}…`;
}
