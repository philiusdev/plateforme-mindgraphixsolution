import { ARRET_RECHERCHE_V1 } from "@/lib/arrets-console-payload";
import { arretConsole } from "@/lib/arrets-console";

/**
 * Recherche v1 authentifiee par cle de site : retiree.
 *
 * L'index vivait dans la table `search_index` de Supabase. mgs expose une
 * recherche globale de console (`GET /api/admin/recherche`, session
 * administrateur, contrat par groupes), pas d'equivalent authentifie par
 * cle de site, et aucun consommateur de la console ni des sites clients
 * n'appelle cette route : `410 Gone` explicite, aucune recherche executee.
 */
export const dynamic = "force-dynamic";

export async function GET() {
  return arretConsole(ARRET_RECHERCHE_V1);
}
