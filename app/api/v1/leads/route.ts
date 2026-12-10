import { proxySite } from "@/lib/mgs-api/site-proxy";

/**
 * Demande publique d'un visiteur, enregistrée par `mgs-vps`.
 *
 * La route garde son chemin historique pour les formulaires qui appellent
 * encore la plateforme. Les clés de site et le secret sont relayés tels quels ;
 * mgs reste seul juge de l'authentification, du rattachement et de la limite de
 * débit. Aucun accès Supabase n'est fait ici.
 */
export const dynamic = "force-dynamic";

export async function POST(request: Request) {
  return proxySite(request, "/api/v1/leads");
}
