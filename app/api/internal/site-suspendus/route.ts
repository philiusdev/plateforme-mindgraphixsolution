import { NextResponse } from "next/server";

import { autoriserCron } from "@/lib/cron-auth";
import { ARRET_SITE_SUSPENDUS } from "@/lib/arrets-console-payload";
import { arretConsole } from "@/lib/arrets-console";

/**
 * Surveillance planifiee des sites suspendus : indisponible.
 *
 * La liste des sites archives et le journal d'alerte vivaient dans la base
 * de la console ; mgs n'expose pas de liste equivalente pour cette
 * surveillance. La protection `CRON_SECRET` reste la premiere instruction
 * (401 inchange pour un appel non autorise), puis la route repond `503`
 * explicite : aucune lecture de sites, aucune sonde des URL publiques et
 * aucune ligne de journal ici. Le workflow planifie echoue donc
 * explicitement toutes les 30 minutes tant que l'equivalent mgs n'existe
 * pas, plutot que de rapporter une surveillance qui n'a pas eu lieu.
 */

export const dynamic = "force-dynamic";
export const maxDuration = 60;

export async function GET(request: Request) {
  if (!autoriserCron(request)) {
    return NextResponse.json(
      {
        error: "Non autorisé.",
        code: "NON_AUTORISE",
        ...(process.env.CRON_SECRET
          ? {}
          : { detail: "CRON_SECRET n'est pas configuré sur le déploiement." }),
      },
      { status: 401 },
    );
  }

  return arretConsole(ARRET_SITE_SUSPENDUS);
}
