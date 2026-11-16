/**
 * Double de `@/lib/platform-admin-auth` pour les tests d'echec.
 *
 * La garde reelle lit les cookies, interroge Supabase Auth puis le registre
 * `platform_admins` : hors d'un navigateur, elle ne peut pas etre exercee.
 * Ces tests verifient la gestion des pannes des dependances en aval de la
 * garde — les stubs rendent donc un administrateur `owner` authentifie,
 * comme le ferait la garde sur une requete d'exploitation reelle.
 */

export async function requirePlatformPermission() {
  return { email: "admin@echec.test", role: "owner" };
}

export async function requirePlatformAdmin() {
  return { email: "admin@echec.test", role: "owner" };
}

export async function estAdministrateurPlateforme() {
  return true;
}
