import { NextResponse } from "next/server";

import {
  construireCorpsArretConsole,
  type ArretConsole,
} from "./arrets-console-payload.ts";

/**
 * Reponse d'arret explicite d'une route console retiree ou non portee.
 *
 * `410 Gone` quand plus aucun consommateur n'appelle la route et que mgs
 * n'expose pas le meme contrat ; `503` quand un consommateur reel (cron,
 * runner, fournisseur) appelle encore mais que l'equivalent mgs manque.
 * Dans les deux cas le corps nomme le code, la raison et, quand il existe,
 * le remplacement reel. Aucune lecture ni ecriture de base n'est faite ici.
 */
export function arretConsole(arret: ArretConsole): NextResponse {
  return NextResponse.json(construireCorpsArretConsole(arret), {
    status: arret.statut,
    headers: { "Cache-Control": "no-store, private" },
  });
}
