/**
 * Double de `@/lib/site-critical` pour les tests d'echec.
 *
 * La protection reelle interroge la base pour savoir si le projet Vercel
 * appartient a la plateforme ou a la vitrine publique. Les tests d'echec
 * visent un projet client ordinaire, jamais protege : le double rend
 * `false` sans toucher au registre des projets proteges.
 */

export async function siteEstProtege() {
  return false;
}
