import { ARRET_WORKFLOWS_V1 } from "@/lib/arrets-console-payload";
import { arretConsole } from "@/lib/arrets-console";

/**
 * Workflows d'automatisation v1 : retires.
 *
 * Aucun consommateur de la console ni des sites friperie-app, FasoMode,
 * site-vitrine n'appelle cette route (verifie par grep) et mgs n'expose pas
 * ce contrat : `410 Gone` explicite, sans lecture ni ecriture en base.
 * Les automatisations reelles vivent dans le worker de mgs-vps.
 */
export const dynamic = "force-dynamic";

export async function GET() {
  return arretConsole(ARRET_WORKFLOWS_V1);
}

export async function POST() {
  return arretConsole(ARRET_WORKFLOWS_V1);
}
