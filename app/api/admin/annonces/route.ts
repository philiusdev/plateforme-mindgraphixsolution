import { exigerReauthentification } from "@/lib/admin-step-up-http";
import { proxyAdmin } from "@/lib/mgs-api/admin-proxy";
import { requirePlatformPermission } from "@/lib/platform-admin-auth";

/**
 * Annonces de la plateforme.
 *
 * Le filtrage, la pagination, la sanitation HTML, le ciblage des sites et le
 * journal sont faits par `mgs-vps`. La console ne lit plus `announcements`.
 * Toute ecriture exige une session ouverte depuis moins de dix minutes puis
 * le code personnel : `mgs-vps` reapplique les deux et repond
 * `SESSION_NON_FRAICHE` ou le refus du code ; la console pre-verifie le code
 * avant le relais, sans pouvoir contourner le refus.
 */
export async function GET(request: Request) {
  const authorization = await requirePlatformPermission(request, "announcements.view");
  if ("response" in authorization) return authorization.response;

  return proxyAdmin(request, {
    chemin: "/v1/admin/announcements",
    search: new URL(request.url).search,
  });
}

export async function POST(request: Request) {
  const authorization = await requirePlatformPermission(request, "announcements.manage");
  if ("response" in authorization) return authorization.response;

  const reauthentification = await exigerReauthentification(request, authorization.email);
  if (reauthentification) return reauthentification;

  return proxyAdmin(request, { chemin: "/v1/admin/announcements" });
}

export async function PATCH(request: Request) {
  const authorization = await requirePlatformPermission(request, "announcements.manage");
  if ("response" in authorization) return authorization.response;

  const reauthentification = await exigerReauthentification(request, authorization.email);
  if (reauthentification) return reauthentification;

  return proxyAdmin(request, { chemin: "/v1/admin/announcements" });
}

export async function DELETE(request: Request) {
  const authorization = await requirePlatformPermission(request, "announcements.manage");
  if ("response" in authorization) return authorization.response;

  const reauthentification = await exigerReauthentification(request, authorization.email);
  if (reauthentification) return reauthentification;

  return proxyAdmin(request, { chemin: "/v1/admin/announcements" });
}
