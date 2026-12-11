import { ARRET_SAUVEGARDES_V1 } from "@/lib/arrets-console-payload";
import { arretConsole } from "@/lib/arrets-console";

/**
 * Export et restauration depuis la console : refuses.
 *
 * La restauration etait deja fermee aux cles de site, et l'export lisait
 * les tables de l'espace en base. Les sauvegardes reelles sont produites
 * et restaurees sur le VPS (`infra/scripts/backup.sh` et
 * `infra/scripts/restore.sh`) : `410 Gone` explicite, aucune donnee
 * exportee ni restauree depuis la console.
 */
export const dynamic = "force-dynamic";

export async function GET() {
  return arretConsole(ARRET_SAUVEGARDES_V1);
}

export async function POST() {
  return arretConsole(ARRET_SAUVEGARDES_V1);
}
