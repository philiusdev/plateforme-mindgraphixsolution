import { proxySite } from "@/lib/mgs-api/site-proxy";

/**
 * Ouverture d'un ticket par un site client.
 *
 * mgs-vps porte desormais la creation et la lecture des tickets. Cette route
 * relaie la requete avec la cle du site ; elle ne lit ni n'ecrit Supabase.
 */
export async function POST(request: Request) {
  return proxySite(request, "/api/v1/tickets");
}
