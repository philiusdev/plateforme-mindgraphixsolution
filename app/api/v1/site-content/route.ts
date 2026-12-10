import { proxySite } from "@/lib/mgs-api/site-proxy";

/**
 * Contenu public de la vitrine, tenu par `mgs-vps`.
 *
 * La route conserve son chemin historique : les sites qui appellent encore la
 * plateforme sont relayés tels quels. La vitrine officielle appelle déjà
 * directement `mgs-vps` via `MGS_PLATFORM_URL`.
 */
export const dynamic = "force-dynamic";

export async function GET(request: Request) {
  return proxySite(request, "/api/v1/site-content");
}
