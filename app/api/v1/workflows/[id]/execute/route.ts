import { ARRET_WORKFLOWS_V1 } from "@/lib/arrets-console-payload";
import { arretConsole } from "@/lib/arrets-console";

/**
 * Execution d'un workflow v1 : retiree.
 *
 * Voir `app/api/v1/workflows/route.ts` : aucun consommateur trouve par grep
 * et aucun equivalent mgs. `410 Gone` explicite : rien n'est execute ici.
 */
export const dynamic = "force-dynamic";

export async function POST() {
  return arretConsole(ARRET_WORKFLOWS_V1);
}
