/**
 * Double de `@/lib/comptes-fournisseurs` pour les tests d'echec.
 *
 * Le vrai module dechiffre les jetons fournisseurs stockes en base ; ici,
 * un jeton factice non secret suffit a franchir la branche « projet Vercel
 * relie » sans toucher au coffre. Aucune valeur reelle n'est lue ni
 * journalisee.
 */

export async function jetonsSite() {
  return { vercelToken: "jeton-vercel-factice-non-secret", vercelTeamId: "equipe-test" };
}

export async function jetonCompte() {
  return { token: "jeton-github-factice-non-secret" };
}
