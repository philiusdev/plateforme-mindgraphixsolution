import { proxySite } from "@/lib/mgs-api/site-proxy";

/**
 * Catalogue public de l'agence.
 *
 * La lecture vit dans mgs-vps depuis la bascule de l'agence. Cette route
 * conservait encore la couche Supabase : le site pouvait donc afficher un
 * catalogue different de celui que l'administration venait de modifier. Elle
 * relaie desormais mgs avec la cle du site, sans aucun acces Supabase.
 */
export async function GET(request: Request) {
  return proxySite(request, "/api/v1/agency/catalogue");
}
