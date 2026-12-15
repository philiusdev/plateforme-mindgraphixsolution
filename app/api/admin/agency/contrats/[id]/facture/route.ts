import { exigerReauthentification } from "@/lib/admin-step-up-http";
import { proxyAdmin } from "@/lib/mgs-api/admin-proxy";
import { requirePlatformPermission } from "@/lib/platform-admin-auth";

/**
 * Émission de la facture d'un contrat signé.
 *
 * Le montant vient du devis accepté, jamais du corps de la requête. `mgs-vps`
 * applique la permission, la session fraîche, le code personnel, le numéro et
 * le journal dans la même transaction.
 */
export async function POST(
  request: Request,
  context: { params: Promise<{ id: string }> },
) {
  const authorization = await requirePlatformPermission(request, "billing.manage");
  if ("response" in authorization) return authorization.response;

  const reauthentification = await exigerReauthentification(request, authorization.email);
  if (reauthentification) return reauthentification;

  const { id } = await context.params;
  return proxyAdmin(request, {
    chemin: `/v1/admin/agency/contrats/${encodeURIComponent(id)}/facture`,
  });
}
