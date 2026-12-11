import { ARRET_WEBHOOKS_V1 } from "@/lib/arrets-console-payload";
import { arretConsole } from "@/lib/arrets-console";

/**
 * Gestion des webhooks sortants : retiree.
 *
 * La configuration vivait dans la table `webhooks_config` de Supabase.
 * Aucun equivalent n'existe sur mgs-vps et aucun consommateur de la console
 * ni des sites friperie-app, FasoMode, site-vitrine n'appelle cette route
 * (verifie par grep) : toutes les methodes rendent `410 Gone` explicite,
 * sans aucune lecture ni ecriture en base.
 */
export const dynamic = "force-dynamic";

export async function GET() {
  return arretConsole(ARRET_WEBHOOKS_V1);
}

export async function POST() {
  return arretConsole(ARRET_WEBHOOKS_V1);
}
