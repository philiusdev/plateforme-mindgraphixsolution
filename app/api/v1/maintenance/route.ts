import { relayerCron } from "@/lib/mgs-api/cron-relay";

/**
 * Entretien periodique de la base, une fois par jour.
 *
 * La purge des journaux, des demandes de la vitrine et des activites clients
 * vit desormais dans `mgs-vps` : cette route ne fait que relayer l'appel de la
 * tache planifiee, avec le secret du service. Aucun acces Supabase.
 */

export const dynamic = "force-dynamic";

export const maxDuration = 60;

export async function GET(request: Request) {
  return relayerCron(request, "/api/v1/maintenance");
}
