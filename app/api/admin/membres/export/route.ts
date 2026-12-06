import { proxyAdmin } from "@/lib/mgs-api/admin-proxy";
import { requirePlatformPermission } from "@/lib/platform-admin-auth";

/**
 * Export CSV des membres d'un espace.
 *
 * `mgs-vps` construit le CSV, neutralise les formules et journalise l'export.
 * `brut` empêche la console de parser la réponse et conserve l'en-tête
 * `Content-Disposition` pour le téléchargement.
 */
export async function GET(request: Request) {
  const authorization = await requirePlatformPermission(request, "clients.view");
  if ("response" in authorization) return authorization.response;

  return proxyAdmin(request, {
    chemin: "/v1/admin/membres/export",
    search: new URL(request.url).search,
    brut: true,
  });
}
