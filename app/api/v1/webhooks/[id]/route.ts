import { ARRET_WEBHOOKS_V1 } from "@/lib/arrets-console-payload";
import { arretConsole } from "@/lib/arrets-console";

/**
 * Detail et modification d'un webhook sortant : retires.
 *
 * Meme decision que la liste (`app/api/v1/webhooks/route.ts`) : `410 Gone`
 * explicite, aucune configuration lue, modifiee ou supprimee ici.
 */
export const dynamic = "force-dynamic";

export async function GET() {
  return arretConsole(ARRET_WEBHOOKS_V1);
}

export async function PATCH() {
  return arretConsole(ARRET_WEBHOOKS_V1);
}

export async function DELETE() {
  return arretConsole(ARRET_WEBHOOKS_V1);
}
