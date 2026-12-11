import { ARRET_SAUVEGARDES_V1 } from "@/lib/arrets-console-payload";
import { arretConsole } from "@/lib/arrets-console";

/**
 * Historique des sauvegardes globales : retire.
 *
 * Meme decision que la racine (`app/api/v1/backup/route.ts`) : `410 Gone`
 * explicite. Les sauvegardes reelles vivent sur le VPS
 * (`infra/scripts/backup.sh`), pas dans la console.
 */
export const dynamic = "force-dynamic";

export async function GET() {
  return arretConsole(ARRET_SAUVEGARDES_V1);
}
