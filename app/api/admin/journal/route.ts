import { proxyAdmin } from "@/lib/mgs-api/admin-proxy";
import { requirePlatformPermission } from "@/lib/platform-admin-auth";

/**
 * Journal d'administration.
 *
 * La lecture, les filtres et le masquage des valeurs vivent dans `mgs-vps`.
 * La console ne joint plus `admin_audit_log` dans Supabase.
 */
export async function GET(request: Request) {
  const authorization = await requirePlatformPermission(request, "audit.view");
  if ("response" in authorization) return authorization.response;

  return proxyAdmin(request, {
    chemin: "/v1/admin/journal",
    search: new URL(request.url).search,
  });
}

/**
 * Le journal est en lecture seule.
 *
 * Next.js repondrait 405 sans en-tete `Allow`; on garde le contrat explicite
 * de l'ancienne route : 405 et `Allow: GET`, jamais un 404 trompeur.
 */
function methodeInterdite(): Response {
  return new Response(null, { status: 405, headers: { Allow: "GET" } });
}

export const POST = methodeInterdite;
export const PUT = methodeInterdite;
export const PATCH = methodeInterdite;
export const DELETE = methodeInterdite;
