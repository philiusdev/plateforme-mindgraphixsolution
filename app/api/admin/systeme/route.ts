import { proxyAdmin } from "@/lib/mgs-api/admin-proxy";
import { requirePlatformPermission } from "@/lib/platform-admin-auth";

/**
 * Mesures systeme du serveur (charge, memoire, disque, duree de service).
 *
 * Les mesures vivent dans `mgs-vps`, qui applique `security.view`. La console
 * relaie sans completer les champs absents : un champ manquant se lit
 * « Non renseigne » a l'ecran, jamais une valeur estimee.
 */
export async function GET(request: Request) {
  const authorization = await requirePlatformPermission(request, "security.view");
  if ("response" in authorization) return authorization.response;

  return proxyAdmin(request, {
    chemin: "/v1/admin/systeme",
    search: new URL(request.url).search,
  });
}
