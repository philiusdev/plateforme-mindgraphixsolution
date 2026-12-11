import { ARRET_CLES_API_V1 } from "@/lib/arrets-console-payload";
import { arretConsole } from "@/lib/arrets-console";

/**
 * Revocation d'une cle API par la console : retiree.
 *
 * Meme decision que la liste (`app/api/v1/sites/keys/route.ts`) : `410 Gone`
 * explicite, aucune cle revoquee ici.
 */
export const dynamic = "force-dynamic";

export async function DELETE() {
  return arretConsole(ARRET_CLES_API_V1);
}
