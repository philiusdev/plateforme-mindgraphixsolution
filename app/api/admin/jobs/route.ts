import { proxyAdmin } from "@/lib/mgs-api/admin-proxy";
import { requirePlatformPermission } from "@/lib/platform-admin-auth";

/**
 * Files et taches recentes en arriere-plan.
 *
 * Les compteurs par file et l'historique recent vivent dans `mgs-vps`, qui
 * applique `development.view`. La console relaie en lecture seule : aucun
 * bouton de relance n'existe, parce qu'aucun contrat ne le porte.
 */
export async function GET(request: Request) {
  const authorization = await requirePlatformPermission(request, "development.view");
  if ("response" in authorization) return authorization.response;

  return proxyAdmin(request, {
    chemin: "/v1/admin/jobs",
    search: new URL(request.url).search,
  });
}
