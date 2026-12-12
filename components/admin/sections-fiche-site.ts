/**
 * Sections de la fiche site visibles pour le role courant.
 *
 * ---------------------------------------------------------------------------
 * POURQUOI CE MODULE
 * ---------------------------------------------------------------------------
 * La navigation de la fiche listait toutes les sections, puis le contenu
 * repondait « pas accessible avec votre role » une fois la section ouverte :
 * Facturation, Tickets, Connexion technique et Developpement etaient gardees
 * apres coup, Paiements et Synthese ne l'etaient pas du tout. Un onglet qui
 * mene a un refus se lit comme une panne, pas comme un droit.
 *
 * Meme patron que `ongletsVisibles` de la navigation principale : ce que le
 * role permet d'abord, et tant que la lecture n'a pas repondu, la section
 * reste visible — la cacher pendant le chargement la ferait disparaitre puis
 * revenir sous le curseur. Les permissions viennent de l'overview deja lu
 * (`support`, `billing`, `security`, `development`) ; Paiements suit
 * `sites.view` (garde de sa route de lecture) et Synthese `dashboard.view`
 * (garde de la route du resume executif), derives du role deja connu, sans
 * nouvel appel.
 */

import { roleAutorisePermission } from "../../lib/permissions-administration.ts";
import type { NiveauAdministration } from "../../lib/niveaux-administration.ts";

export type SectionFicheId =
  | "overview"
  | "health"
  | "domain"
  | "billing"
  | "tickets"
  | "paiements"
  | "synthese"
  | "boutique"
  | "technical"
  | "development";

/** Les quatre permissions de section que l'overview renvoie deja. */
export type PermissionsSectionsFiche = {
  support?: boolean | null;
  billing?: boolean | null;
  security?: boolean | null;
  development?: boolean | null;
};

export type ContexteSectionsFiche = {
  /** `undefined` tant que l'overview n'a pas repondu : rien n'est encore cache. */
  permissions?: PermissionsSectionsFiche | null;
  role: NiveauAdministration;
  /** Type du site lu dans l'overview ; absent tant qu'il n'est pas lu. */
  siteType?: string | null;
};

export function estSectionFicheVisible(
  section: SectionFicheId,
  contexte: ContexteSectionsFiche,
): boolean {
  const { permissions, role, siteType } = contexte;
  switch (section) {
    case "overview":
    case "health":
    case "domain":
      return true;
    case "billing":
      return !permissions || permissions.billing === true;
    case "tickets":
      return !permissions || permissions.support === true;
    case "technical":
      return !permissions || permissions.security === true;
    case "development":
      return !permissions || permissions.development === true;
    case "paiements":
      return roleAutorisePermission(role, "sites.view");
    case "synthese":
      return roleAutorisePermission(role, "dashboard.view");
    case "boutique":
      return siteType === "boutique" && roleAutorisePermission(role, "sites.view");
    default:
      return false;
  }
}

export function sectionsFicheVisibles<S extends { id: SectionFicheId }>(
  sections: readonly S[],
  contexte: ContexteSectionsFiche,
): S[] {
  return sections.filter((item) => estSectionFicheVisible(item.id, contexte));
}
