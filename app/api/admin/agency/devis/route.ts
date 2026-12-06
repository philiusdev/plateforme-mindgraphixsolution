import { proxyAdmin } from "@/lib/mgs-api/admin-proxy";
import { requirePlatformPermission } from "@/lib/platform-admin-auth";

/**
 * Devis de l'agence.
 *
 * `mgs-vps` liste, pagine, crée et journalise les devis dans la même
 * transaction que leurs lignes. La console ne lit plus `agency_quotes` ni
 * `agency_quote_items`.
 */
export async function GET(request: Request) {
  const authorization = await requirePlatformPermission(request, "agency.view");
  if ("response" in authorization) return authorization.response;

  return proxyAdmin(request, {
    chemin: "/v1/admin/agency/devis",
    search: new URL(request.url).search,
  });
}

export async function POST(request: Request) {
  const authorization = await requirePlatformPermission(request, "agency.manage");
  if ("response" in authorization) return authorization.response;

  return proxyAdmin(request, { chemin: "/v1/admin/agency/devis" });
}
