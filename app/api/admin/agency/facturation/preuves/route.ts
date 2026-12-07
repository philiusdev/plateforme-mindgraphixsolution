import { proxyAdmin } from "@/lib/mgs-api/admin-proxy";
import { requirePlatformPermission } from "@/lib/platform-admin-auth";

/**
 * File des preuves de paiement.
 *
 * Le filtre de statut, la taille de page et la portée de l'administrateur sont
 * appliqués par `mgs-vps` ; la console ne lit plus `payment_proofs` pour
 * afficher cette liste.
 */
export async function GET(request: Request) {
  const authorization = await requirePlatformPermission(request, "billing.view");
  if ("response" in authorization) return authorization.response;

  return proxyAdmin(request, {
    chemin: "/v1/admin/agency/facturation/preuves",
    search: new URL(request.url).search,
  });
}
