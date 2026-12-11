import { ARRET_SYNC_V1 } from "@/lib/arrets-console-payload";
import { arretConsole } from "@/lib/arrets-console";

/**
 * Synchronisation incrementale d'un site : retiree.
 *
 * Aucun consommateur de la console ni des sites friperie-app, FasoMode,
 * site-vitrine n'appelle cette route (verifie par grep) : `410 Gone`
 * explicite, sans lecture en base. Le remplacement est l'enveloppe complete
 * `GET /api/v1/agency`, relaiee vers mgs.
 */
export const dynamic = "force-dynamic";

export async function GET() {
  return arretConsole(ARRET_SYNC_V1);
}
