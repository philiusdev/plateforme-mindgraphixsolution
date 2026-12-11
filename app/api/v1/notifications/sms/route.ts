import { ARRET_NOTIFICATION_SMS_V1 } from "@/lib/arrets-console-payload";
import { arretConsole } from "@/lib/arrets-console";

/**
 * Envoi de SMS au nom d'un site : retire.
 *
 * Aucun endpoint SMS n'existe sur mgs et aucun prestataire SMS n'y est
 * configure ; aucun consommateur trouve n'appelle cette route : `410 Gone`
 * explicite, aucun SMS envoye ni journalise ici.
 */
export const dynamic = "force-dynamic";

export async function POST() {
  return arretConsole(ARRET_NOTIFICATION_SMS_V1);
}
