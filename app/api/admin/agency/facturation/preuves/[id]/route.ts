import { exigerReauthentification } from "@/lib/admin-step-up-http";
import { proxyAdmin } from "@/lib/mgs-api/admin-proxy";
import { requirePlatformPermission } from "@/lib/platform-admin-auth";

/**
 * Une preuve de paiement : téléchargement du fichier et décision.
 *
 * Le GET renvoie les octets tels quels ; le corps n'est pas parsé. La
 * validation ou le rejet d'une preuve est un acte comptable : la console
 * demande le code personnel, puis `mgs-vps` contrôle la session fraîche, la
 * portée et l'unicité de la décision dans sa transaction.
 */
export async function GET(
  request: Request,
  context: { params: Promise<{ id: string }> },
) {
  const authorization = await requirePlatformPermission(request, "billing.view");
  if ("response" in authorization) return authorization.response;

  const { id } = await context.params;
  return proxyAdmin(request, {
    chemin: `/v1/admin/agency/facturation/preuves/${encodeURIComponent(id)}`,
    search: new URL(request.url).search,
  });
}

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
    chemin: `/v1/admin/agency/facturation/preuves/${encodeURIComponent(id)}`,
  });
}
