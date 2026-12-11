import { ARRET_CLES_API_V1 } from "@/lib/arrets-console-payload";
import { arretConsole } from "@/lib/arrets-console";

/**
 * Rotation de cle API par le site : retiree.
 *
 * Meme constat que `app/api/v1/api-keys/route.ts` : aucune cle active connue,
 * aucun contrat mgs d'auto-gestion, aucun consommateur trouve par grep.
 * `410 Gone` explicite, aucune cle tournee ici. Le remplacement reel est la
 * rotation d'identifiants techniques par l'administration
 * (`POST /api/admin/sites/credential`, relais mgs).
 */
export const dynamic = "force-dynamic";

export async function POST() {
  return arretConsole(ARRET_CLES_API_V1);
}
