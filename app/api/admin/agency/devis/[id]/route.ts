import { exigerReauthentification } from "@/lib/admin-step-up-http";
import { proxyAdmin } from "@/lib/mgs-api/admin-proxy";
import { requirePlatformPermission } from "@/lib/platform-admin-auth";

/**
 * Un devis de l'agence : détail, envoi et décision.
 *
 * `mgs-vps` lit le devis, ses lignes, le contrat et les factures liés, puis
 * applique l'envoi ou la décision avec la session fraîche et le journal. La
 * console ne peut plus changer un statut ni recalculer un montant.
 */
export async function GET(
  request: Request,
  context: { params: Promise<{ id: string }> },
) {
  const authorization = await requirePlatformPermission(request, "agency.view");
  if ("response" in authorization) return authorization.response;

  const { id } = await context.params;
  return proxyAdmin(request, {
    chemin: `/v1/admin/agency/devis/${encodeURIComponent(id)}`,
  });
}

export async function PATCH(
  request: Request,
  context: { params: Promise<{ id: string }> },
) {
  const authorization = await requirePlatformPermission(request, "agency.manage");
  if ("response" in authorization) return authorization.response;

  const reauthentification = await exigerReauthentification(request, authorization.email);
  if (reauthentification) return reauthentification;

  const { id } = await context.params;
  return proxyAdmin(request, {
    chemin: `/v1/admin/agency/devis/${encodeURIComponent(id)}`,
  });
}

export async function POST(
  request: Request,
  context: { params: Promise<{ id: string }> },
) {
  const authorization = await requirePlatformPermission(request, "agency.manage");
  if ("response" in authorization) return authorization.response;

  const reauthentification = await exigerReauthentification(request, authorization.email);
  if (reauthentification) return reauthentification;

  const { id } = await context.params;
  return proxyAdmin(request, {
    chemin: `/v1/admin/agency/devis/${encodeURIComponent(id)}`,
  });
}
