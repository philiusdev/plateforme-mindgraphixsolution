import { ARRET_WORKFLOWS_V1 } from "@/lib/arrets-console-payload";
import { arretConsole } from "@/lib/arrets-console";

/**
 * Workflow v1 d'un site : retire.
 *
 * Voir `app/api/v1/workflows/route.ts` : aucun consommateur trouve par grep
 * dans la console, friperie-app, FasoMode ni la vitrine, et aucun equivalent
 * mgs. `410 Gone` explicite, sans lecture ni ecriture en base.
 */
export const dynamic = "force-dynamic";

export async function GET() {
  return arretConsole(ARRET_WORKFLOWS_V1);
}

export async function PATCH() {
  return arretConsole(ARRET_WORKFLOWS_V1);
}

export async function DELETE() {
  return arretConsole(ARRET_WORKFLOWS_V1);
}
