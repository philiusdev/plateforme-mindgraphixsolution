import { ARRET_CLES_API_V1 } from "@/lib/arrets-console-payload";
import { arretConsole } from "@/lib/arrets-console";

/**
 * Liste plate des cles API (console) : retiree.
 *
 * Aucune cle active n'est connue en base et mgs n'expose pas ce contrat :
 * `410 Gone` explicite, aucune liste lue ici. La rotation des identifiants
 * d'un site passe par `POST /api/admin/sites/credential` (relais mgs).
 */
export const dynamic = "force-dynamic";

export async function GET() {
  return arretConsole(ARRET_CLES_API_V1);
}
