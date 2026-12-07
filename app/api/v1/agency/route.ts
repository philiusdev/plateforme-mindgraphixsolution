import { proxySite } from "@/lib/mgs-api/site-proxy";

/**
 * Enveloppe agence du site.
 *
 * La lecture et l'ETag sont desormais tenus par `mgs-vps` ; la console ne lit
 * plus Supabase pour cette route. Le site garde son origine et sa cle.
 */
export async function GET(request: Request) {
  return proxySite(request, "/api/v1/agency");
}
