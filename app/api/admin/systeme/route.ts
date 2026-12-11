import { proxyAdmin } from "@/lib/mgs-api/admin-proxy";
import { requirePlatformPermission } from "@/lib/platform-admin-auth";

/**
 * Metriques systeme du conteneur qui execute l'API, en lecture seule.
 *
 * Les valeurs (charge, memoire, disque, fournisseurs et migrations
 * appliquees) sont lues par `mgs-vps` ; un champ illisible y vaut `null`
 * avec un avertissement nomme. La console garde `security.view` et
 * relaie tel quel : aucun zero n'est invente ici quand un champ manque.
 */
export async function GET(request: Request) {
  const authorization = await requirePlatformPermission(request, "security.view");
  if ("response" in authorization) return authorization.response;

  return proxyAdmin(request, { chemin: "/v1/admin/systeme" });
}
