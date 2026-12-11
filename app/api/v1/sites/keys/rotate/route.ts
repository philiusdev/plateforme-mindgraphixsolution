import { ARRET_CLES_API_V1 } from "@/lib/arrets-console-payload";
import { arretConsole } from "@/lib/arrets-console";

/**
 * Rotation de la cle API par le site lui-meme : retiree.
 *
 * Aucun endpoint mgs d'auto-rotation n'existe et aucune cle active n'est
 * connue en base : `410 Gone` explicite, aucune cle tournee ici. Le
 * remplacement reel est la rotation administree des identifiants
 * techniques (`POST /api/admin/sites/credential`, relais mgs).
 */
export const dynamic = "force-dynamic";

export async function POST() {
  return arretConsole(ARRET_CLES_API_V1);
}
