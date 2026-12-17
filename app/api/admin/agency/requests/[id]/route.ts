import { exigerReauthentification } from "@/lib/admin-step-up-http";
import { actionExigeCodePersonnel } from "@/lib/agency-validation";
import { proxyAdmin } from "@/lib/mgs-api/admin-proxy";
import { requirePlatformPermission } from "@/lib/platform-admin-auth";

/**
 * Une demande d'agence : détail et transition.
 *
 * La lecture, les événements et les règles de transition vivent dans
 * `mgs-vps`. Une transition qui engage un montant ou un geste terminal
 * (refuser, annuler, livrer) garde le code personnel avant le relais.
 */
export async function GET(
  request: Request,
  context: { params: Promise<{ id: string }> },
) {
  const authorization = await requirePlatformPermission(request, "agency.view");
  if ("response" in authorization) return authorization.response;

  const { id } = await context.params;
  return proxyAdmin(request, {
    chemin: `/v1/admin/agency/requests/${encodeURIComponent(id)}`,
  });
}

export async function PATCH(
  request: Request,
  context: { params: Promise<{ id: string }> },
) {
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

  const { id } = await context.params;
  return proxyAdmin(request, {
    chemin: `/v1/admin/agency/requests/${encodeURIComponent(id)}`,
    body: corps,
  });
}
