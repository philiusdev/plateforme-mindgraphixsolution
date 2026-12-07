import { exigerReauthentification } from "@/lib/admin-step-up-http";
import { proxyAdmin } from "@/lib/mgs-api/admin-proxy";
import { requirePlatformPermission } from "@/lib/platform-admin-auth";

/**
 * Configuration de l'agence : identité, bouton flottant et catalogue.
 *
 * Les services, les formules, les espaces et le journal vivent dans `mgs-vps`.
 * La console garde la même permission et la même confirmation par code
 * personnel avant une écriture ; le champ fautif d'un refus est remonté tel
 * quel pour que le formulaire le mette en évidence.
 */
export async function GET(request: Request) {
  const authorization = await requirePlatformPermission(request, "agency.view");
  if ("response" in authorization) return authorization.response;

  return proxyAdmin(request, {
    chemin: "/v1/admin/agency/config",
    search: new URL(request.url).search,
  });
}

export async function PATCH(request: Request) {
  const authorization = await requirePlatformPermission(request, "agency.manage");
  if ("response" in authorization) return authorization.response;

  const reauthentification = await exigerReauthentification(request, authorization.email);
  if (reauthentification) return reauthentification;

  return proxyAdmin(request, { chemin: "/v1/admin/agency/config" });
}
