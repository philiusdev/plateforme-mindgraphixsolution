import { proxyAdmin } from "@/lib/mgs-api/admin-proxy";
import { requirePlatformPermission } from "@/lib/platform-admin-auth";

/**
 * Transfert d'une demande vitrine vers la file de l'agence.
 *
 * La transaction, le verrouillage de la demande et le journal sont faits par
 * `mgs-vps`. La console ne peut plus transférer deux fois ni simuler un succès.
 */
export async function POST(request: Request) {
  const authorization = await requirePlatformPermission(request, "agency.manage");
  if ("response" in authorization) return authorization.response;

  return proxyAdmin(request, { chemin: "/v1/admin/leads/convert" });
}
