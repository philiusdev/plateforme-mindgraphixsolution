import { proxySite } from "@/lib/mgs-api/site-proxy";

/**
 * Relais d'activite des sites clients.
 *
 * Le tenant et le site sont resolus par `mgs-vps` a partir de la cle de site ;
 * le corps ne peut pas les choisir. Le rejeu reste idempotent par
 * `source_event_id`.
 */
export async function POST(request: Request) {
  return proxySite(request, "/api/v1/activity");
}
