import { proxyAdmin } from "@/lib/mgs-api/admin-proxy";
import { requirePlatformPermission } from "@/lib/platform-admin-auth";

/**
 * Retrait d'un membre d'un espace client.
 *
 * `mgs-vps` vérifie le dernier administrateur, exige une session ouverte depuis
 * moins de dix minutes et journalise le retrait. La console ne supprime plus
 * l'appartenance elle-même.
 */
async function retirer(request: Request) {
  const authorization = await requirePlatformPermission(request, "clients.manage");
  if ("response" in authorization) return authorization.response;

  return proxyAdmin(request, { chemin: "/v1/admin/membres/retirer" });
}

export const POST = retirer;
export const DELETE = retirer;
