import { ARRET_WEBHOOKS_V1 } from "@/lib/arrets-console-payload";
import { arretConsole } from "@/lib/arrets-console";

/**
 * Test d'envoi d'un webhook sortant : retire.
 *
 * Le test envoyait reellement un payload signe vers l'URL fournie. Aucun
 * consommateur ne l'appelle et mgs n'expose pas d'equivalent : `410 Gone`
 * explicite, aucun envoi effectue ici. Les primitives de signature et
 * d'URL sure restent dans `lib/webhooks/` pour les autres appelants.
 */
export const dynamic = "force-dynamic";

export async function POST() {
  return arretConsole(ARRET_WEBHOOKS_V1);
}
