import { exigerReauthentification } from "@/lib/admin-step-up-http";
import { proxyAdmin } from "@/lib/mgs-api/admin-proxy";
import { requirePlatformPermission } from "@/lib/platform-admin-auth";

/**
 * Facture agence : lecture et encaissement.
 *
 * `mgs-vps` vérifie la session fraîche, la permission `billing.manage` et le
 * code personnel avant de marquer une facture payée. La console ne peut plus
 * écrire le statut ni le montant.
 */
export async function GET(
  request: Request,
  context: { params: Promise<{ id: string }> },
) {
  const authorization = await requirePlatformPermission(request, "billing.view");
  if ("response" in authorization) return authorization.response;

  const { id } = await context.params;
  return proxyAdmin(request, {
    chemin: `/v1/admin/agency/factures/${encodeURIComponent(id)}`,
  });
}

export async function PATCH(
  request: Request,
  context: { params: Promise<{ id: string }> },
) {
  const authorization = await requirePlatformPermission(request, "billing.manage");
  if ("response" in authorization) return authorization.response;

  const reauthentification = await exigerReauthentification(request, authorization.email);
  if (reauthentification) return reauthentification;

  const { id } = await context.params;
  return proxyAdmin(request, {
    chemin: `/v1/admin/agency/factures/${encodeURIComponent(id)}`,
  });
}
