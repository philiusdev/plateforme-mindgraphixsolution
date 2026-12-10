import { relayerCron } from "@/lib/mgs-api/cron-relay";

/**
 * Renouvellement des abonnements, une fois par jour.
 *
 * Le moteur vit dans `mgs-vps` : le worker l'execute lui-meme selon sa
 * planification, et cette route n'est qu'un declencheur de secours pour la
 * tache planifiee de Vercel. Elle conserve son chemin et son contrat de
 * reponse ; elle ne lit plus aucune table Supabase.
 */

export const dynamic = "force-dynamic";

export const maxDuration = 60;

export async function GET(request: Request) {
  return relayerCron(request, "/api/v1/billing/renouvellement");
}
