/**
 * Trouve une adresse HTTPS avant l'envoi d'un lien de connexion client.
 *
 * Un espace peut contenir plus de sites que la fenetre PostgREST par defaut.
 * Parcourir des pages triees evite de refuser un site valide cache apres les
 * premiers resultats et borne chaque lecture.
 */
export type SiteInvitation = { id: string; url: string | null };

export const TAILLE_PAGE_SITES_INVITATION = 100;

export async function chercherSiteAvecUrlHttps(
  charger: (
    debut: number,
    taille: number,
  ) => Promise<{ sites: SiteInvitation[] | null; erreur: { message: string } | null }>,
): Promise<SiteInvitation | null> {
  for (let debut = 0; ; debut += TAILLE_PAGE_SITES_INVITATION) {
    const { sites, erreur } = await charger(debut, TAILLE_PAGE_SITES_INVITATION);
    if (erreur) throw new Error(erreur.message);

    const site = (sites ?? []).find((candidat) => {
      if (!candidat.url) return false;
      try {
        const url = new URL(candidat.url);
        return url.protocol === "https:" && !url.username && !url.password;
      } catch {
        return false;
      }
    });
    if (site) return site;
    if (!sites || sites.length < TAILLE_PAGE_SITES_INVITATION) return null;
  }
}
