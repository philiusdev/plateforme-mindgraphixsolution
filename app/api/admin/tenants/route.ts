import { proxyAdmin } from "@/lib/mgs-api/admin-proxy";
import { requirePlatformPermission } from "@/lib/platform-admin-auth";

/**
 * Provisionnement des espaces clients via MGS.
 * La console ne crée jamais directement dans Supabase : l'API VPS valide le
 * rôle plateforme, applique la transaction tenant + propriétaire et journalise.
 */
export async function POST(request: Request) {
  const authorization = await requirePlatformPermission(request, "clients.manage");
  if ("response" in authorization) return authorization.response;

  return proxyAdmin(request, { chemin: "/v1/tenants" });
}
