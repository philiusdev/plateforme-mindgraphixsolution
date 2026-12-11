import { proxyAdmin } from "@/lib/mgs-api/admin-proxy";
import { requirePlatformPermission } from "@/lib/platform-admin-auth";

/**
 * Sauvegardes du socle VPS, en lecture seule.
 *
 * La liste (dumps quotidiens, tailles, empreintes SHA-256 presentes et
 * avertissements nommes) est calculee par `mgs-vps` depuis le repertoire
 * monte en lecture seule dans les conteneurs. La console garde
 * `platform_admins.manage` et relaie : aucun declenchement de sauvegarde
 * n'est propose depuis cet ecran.
 */
export async function GET(request: Request) {
  const authorization = await requirePlatformPermission(request, "platform_admins.manage");
  if ("response" in authorization) return authorization.response;

  return proxyAdmin(request, { chemin: "/v1/admin/sauvegardes" });
}
