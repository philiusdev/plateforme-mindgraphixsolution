/**
 * Politique partagee par l'archivage des sites et leur authentification.
 *
 * Une date d'archivage desactive un site sans toucher a ses identifiants ni a
 * ses ressources externes. Garder la transition dans une petite fonction pure
 * rend explicites les deux seuls changements permis : archiver et restaurer.
 */

export type ActionArchiveSite = "archiver" | "restaurer";

export function transitionArchiveSite(
  action: ActionArchiveSite,
  archivedAt: string | null,
  maintenant: string,
): { modifie: boolean; archivedAt: string | null } {
  if (action === "archiver") {
    return archivedAt
      ? { modifie: false, archivedAt }
      : { modifie: true, archivedAt: maintenant };
  }
  return { modifie: archivedAt !== null, archivedAt: null };
}

export function sitePossedeEspace(siteTenantId: string | null, relationTenantId: string | null): boolean {
  return Boolean(siteTenantId && relationTenantId && siteTenantId === relationTenantId);
}

export function sitePeutEtreAuthentifie(archivedAt: string | null): boolean {
  return archivedAt === null;
}
