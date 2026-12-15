import { exigerReauthentification } from "@/lib/admin-step-up-http";
import { proxyAdmin } from "@/lib/mgs-api/admin-proxy";
import { requirePlatformPermission } from "@/lib/platform-admin-auth";

/**
 * Contenu de la vitrine agence : lecture, brouillon, publication et abandon.
 *
 * L'assainissement, les versions et la fusion du brouillon vivent dans
 * `mgs-vps`. La console ne lit plus la table de contenu ni ne publie un
 * document qu'elle aurait elle-même écrit.
 */
export async function GET(request: Request) {
  const authorization = await requirePlatformPermission(request, "agency.view");
  if ("response" in authorization) return authorization.response;

  return proxyAdmin(request, {
    chemin: "/v1/admin/agency/vitrine",
    search: new URL(request.url).search,
  });
}

export async function PATCH(request: Request) {
  const authorization = await requirePlatformPermission(request, "agency.manage");
  if ("response" in authorization) return authorization.response;

  // Enregistrer un brouillon n'exige pas le code personnel : seul un geste qui
  // engage le public le demande.
  return proxyAdmin(request, { chemin: "/v1/admin/agency/vitrine" });
}

export async function POST(request: Request) {
  const authorization = await requirePlatformPermission(request, "agency.manage");
  if ("response" in authorization) return authorization.response;

  const reauthentification = await exigerReauthentification(request, authorization.email);
  if (reauthentification) return reauthentification;

  return proxyAdmin(request, { chemin: "/v1/admin/agency/vitrine" });
}

export async function DELETE(request: Request) {
  const authorization = await requirePlatformPermission(request, "agency.manage");
  if ("response" in authorization) return authorization.response;

  return proxyAdmin(request, { chemin: "/v1/admin/agency/vitrine" });
}
