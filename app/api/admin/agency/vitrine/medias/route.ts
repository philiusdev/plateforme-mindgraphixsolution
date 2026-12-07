import { exigerReauthentification } from "@/lib/admin-step-up-http";
import { proxyAdmin } from "@/lib/mgs-api/admin-proxy";
import { requirePlatformPermission } from "@/lib/platform-admin-auth";

/**
 * Bibliothèque d'images de la vitrine : lecture et suppression.
 *
 * Le stockage, l'inventaire et la trace de suppression sont tenus par
 * `mgs-vps`. La suppression reste une action sensible : le code personnel est
 * vérifié avant le relais, puis la session fraîche est contrôlée par l'API.
 */
export async function GET(request: Request) {
  const authorization = await requirePlatformPermission(request, "agency.view");
  if ("response" in authorization) return authorization.response;

  return proxyAdmin(request, {
    chemin: "/v1/admin/agency/vitrine/medias",
    search: new URL(request.url).search,
  });
}

export async function DELETE(request: Request) {
  const authorization = await requirePlatformPermission(request, "agency.manage");
  if ("response" in authorization) return authorization.response;

  const reauthentification = await exigerReauthentification(request, authorization.email);
  if (reauthentification) return reauthentification;

  return proxyAdmin(request, { chemin: "/v1/admin/agency/vitrine/medias" });
}
