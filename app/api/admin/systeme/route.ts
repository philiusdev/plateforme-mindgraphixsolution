import { proxyAdmin } from "@/lib/mgs-api/admin-proxy";
import { requirePlatformPermission } from "@/lib/platform-admin-auth";

/**
 * Metriques systeme du conteneur qui execute l'API, en lecture seule.
 *
 * Les valeurs (charge, memoire, disque, fournisseurs et migrations
 * appliquees) sont lues par `mgs-vps`, qui applique `security.view`.
 * La console relaie tel quel, sans completer les champs absents : un
 * champ manquant se lit « Non renseigne » a l'ecran, jamais une valeur
 * estimee.
 */
export async function GET(request: Request) {
  const authorization = await requirePlatformPermission(request, "security.view");
  if ("response" in authorization) return authorization.response;

  return proxyAdmin(request, {
    chemin: "/v1/admin/systeme",
    search: new URL(request.url).search,
  });
}
