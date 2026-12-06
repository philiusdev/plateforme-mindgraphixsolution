import { proxyAdmin } from "@/lib/mgs-api/admin-proxy";
import { requirePlatformPermission } from "@/lib/platform-admin-auth";

/**
 * Couverture des formules : prestations rattachées, abonnements et espaces.
 *
 * Les lectures, les bornes de troncature et le nommage des espaces sont faits
 * par `mgs-vps`. La console ne lit plus `billing_plans`,
 * `billing_subscriptions`, `agency_services` ni `tenants`.
 */
export async function GET(request: Request) {
  const authorization = await requirePlatformPermission(request, "billing.view");
  if ("response" in authorization) return authorization.response;

  return proxyAdmin(request, {
    chemin: "/v1/admin/agency/abonnements",
    search: new URL(request.url).search,
  });
}
