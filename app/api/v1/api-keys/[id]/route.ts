import { ARRET_CLES_API_V1 } from "@/lib/arrets-console-payload";
import { arretConsole } from "@/lib/arrets-console";

/**
 * Detail, renommage et revocation d'une cle API du site : retires.
 *
 * Meme decision que la liste (`app/api/v1/api-keys/route.ts`) : `410 Gone`
 * explicite, aucune cle lue, renommee ni revoquee ici.
 */
export const dynamic = "force-dynamic";

export async function GET() {
  return arretConsole(ARRET_CLES_API_V1);
}

export async function PATCH() {
  return arretConsole(ARRET_CLES_API_V1);
}

export async function DELETE() {
  return arretConsole(ARRET_CLES_API_V1);
}
