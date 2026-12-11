import { ARRET_NOTIFICATION_EMAIL_V1 } from "@/lib/arrets-console-payload";
import { arretConsole } from "@/lib/arrets-console";

/**
 * Envoi d'email au nom d'un site : retire.
 *
 * Le quota horaire et le journal vivaient en base et l'envoi partait chez
 * le prestataire configure sur la console. mgs envoie ses courriels
 * internes par sa propre file, sans endpoint HTTP authentifie par cle de
 * site, et aucun consommateur trouve n'appelle cette route : `410 Gone`
 * explicite, aucun email envoye ni journalise ici.
 */
export const dynamic = "force-dynamic";

export async function POST() {
  return arretConsole(ARRET_NOTIFICATION_EMAIL_V1);
}
