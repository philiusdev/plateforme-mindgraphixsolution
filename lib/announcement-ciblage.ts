/**
 * Regle de visibilite d'une annonce pour un site donne.
 *
 * La regle est ecrite UNE fois ici et utilisee a deux endroits : la route
 * v1 (`app/api/v1/announcements/route.ts`) l'applique en post-filtre apres
 * sa requete SQL, et les tests la couvrent sans base de donnees. La requete
 * SQL reste la premiere barriere — ce post-filtre est la seconde : un site
 * non cible ne peut jamais recevoir l'annonce, meme si la requete etait
 * mal exprimee.
 *
 * Une annonce est visible pour le site si et seulement si :
 *   - elle a commence (starts_at <= maintenant, date valide) ;
 *   - elle n'est pas terminee (ends_at absent, ou >= maintenant, date valide) ;
 *   - elle n'est pas restreinte, ou le site figure dans target_site_ids.
 *
 * Toute date invalide rend l'annonce invisible : une annonce dont la
 * periode est illisible ne doit s'afficher chez personne par accident.
 */

export type AnnonceCiblable = {
  target_site_ids: string[] | null;
  starts_at: string;
  ends_at: string | null;
};

export function estAnnonceVisiblePourSite(
  annonce: AnnonceCiblable,
  siteId: string,
  maintenant: Date = new Date(),
): boolean {
  const instant = maintenant.getTime();
  const debut = Date.parse(annonce.starts_at);
  if (!Number.isFinite(debut) || debut > instant) return false;
  if (annonce.ends_at !== null) {
    const fin = Date.parse(annonce.ends_at);
    // Une fin illisible n'ouvre jamais l'affichage.
    if (!Number.isFinite(fin) || fin < instant) return false;
  }
  if (annonce.target_site_ids !== null && !annonce.target_site_ids.includes(siteId)) {
    return false;
  }
  return true;
}

/** Filtre une liste d'annonces selon la regle ci-dessus, ordre conserve. */
export function filtrerAnnoncesVisibles<T extends AnnonceCiblable>(
  annonces: readonly T[],
  siteId: string,
  maintenant: Date = new Date(),
): T[] {
  return annonces.filter((annonce) => estAnnonceVisiblePourSite(annonce, siteId, maintenant));
}
