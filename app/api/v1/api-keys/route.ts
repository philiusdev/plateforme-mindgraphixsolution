import { ARRET_CLES_API_V1 } from "@/lib/arrets-console-payload";
import { arretConsole } from "@/lib/arrets-console";

/**
 * Cles API du site authentifie : retirees.
 *
 * La table `api_keys` ne porte aucune cle active connue et mgs n'expose pas
 * ce contrat d'auto-gestion : `410 Gone` explicite, aucune cle creee ni
 * tournee ici. Le remplacement reel est la rotation d'identifiants
 * techniques par l'administration (`POST /api/admin/sites/credential`,
 * relais mgs) ; l'authentification des sites par leur paire cle/secret
 * reste inchangee.
 */
export const dynamic = "force-dynamic";

export async function GET() {
  return arretConsole(ARRET_CLES_API_V1);
}

export async function POST() {
  return arretConsole(ARRET_CLES_API_V1);
}
