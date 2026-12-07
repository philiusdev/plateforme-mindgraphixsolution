import { proxyAdmin } from "@/lib/mgs-api/admin-proxy";
import { requirePlatformPermission } from "@/lib/platform-admin-auth";

/** Reverification en direct d'un compte personnel chez le fournisseur. */
export async function POST(request: Request) {
  const authorization = await requirePlatformPermission(request, "development.view");
  if ("response" in authorization) return authorization.response;
  return proxyAdmin(request, { chemin: "/v1/admin/development/comptes/verifier" });
}
