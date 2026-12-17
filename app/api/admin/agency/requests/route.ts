import { exigerReauthentification } from "@/lib/admin-step-up-http";
import { actionExigeCodePersonnel } from "@/lib/agency-validation";
import { proxyAdmin } from "@/lib/mgs-api/admin-proxy";
import { requirePlatformPermission } from "@/lib/platform-admin-auth";

/**
 * File des demandes d'agence.
 *
 * Les filtres, la pagination et les transitions sont exécutés par `mgs-vps`.
 * Une action qui engage un montant (chiffrer, accepter, marquer payée) ou un
 * geste terminal (refuser, annuler, livrer, archiver) garde la confirmation
 * par code personnel avant le relais ; démarrer et noter restent en un clic.
 */
export async function GET(request: Request) {
  const authorization = await requirePlatformPermission(request, "agency.view");
  if ("response" in authorization) return authorization.response;

  return proxyAdmin(request, {
    chemin: "/v1/admin/agency/requests",
    search: new URL(request.url).search,
  });
}

export async function PATCH(request: Request) {
  const authorization = await requirePlatformPermission(request, "agency.manage");
  if ("response" in authorization) return authorization.response;

  const corps = await request.text();
  let action: unknown;
  try {
    action = (JSON.parse(corps) as { action?: unknown } | null)?.action;
  } catch {
    action = null;
  }
  if (typeof action === "string" && actionExigeCodePersonnel(action)) {
    const reauthentification = await exigerReauthentification(request, authorization.email);
    if (reauthentification) return reauthentification;
  }

  return proxyAdmin(request, {
    chemin: "/v1/admin/agency/requests",
    body: corps,
  });
}
