import { proxyAdmin } from "@/lib/mgs-api/admin-proxy";
import { requirePlatformPermission } from "@/lib/platform-admin-auth";

/**
 * Diagnostic de disponibilite de Royal Shop.
 *
 * Les sondes (sante, page de connexion, bouton agence sur la page d'accueil)
 * vivent dans `mgs-vps` : la console relaie la meme permission `sites.view`
 * et le meme contrat (`status`, `resume`, `duree_ms`, `controles`). Elle ne
 * sonde plus elle-meme le site externe.
 */
export async function GET(request: Request) {
  const authorization = await requirePlatformPermission(request, "sites.view");
  if ("response" in authorization) return authorization.response;

  return proxyAdmin(request, {
    chemin: "/v1/admin/agency/royal-shop/readiness",
  });
}
