import { ARRET_SAUVEGARDES_V1 } from "@/lib/arrets-console-payload";
import { arretConsole } from "@/lib/arrets-console";

/**
 * Sauvegardes globales depuis une cle de site : retirees.
 *
 * Elles etaient deja refusees aux cles de site (403) ; la table `backups`
 * et la file de jobs sont retirees. Les sauvegardes reelles sont produites
 * sur le VPS (`infra/scripts/backup.sh`) : `410 Gone` explicite, aucune
 * sauvegarde declenchee ni lue ici.
 */
export const dynamic = "force-dynamic";

export async function GET() {
  return arretConsole(ARRET_SAUVEGARDES_V1);
}

export async function POST() {
  return arretConsole(ARRET_SAUVEGARDES_V1);
}
