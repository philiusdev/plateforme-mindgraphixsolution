import { exigerReauthentification } from "@/lib/admin-step-up-http";
import { proxyAdmin } from "@/lib/mgs-api/admin-proxy";
import { requirePlatformPermission } from "@/lib/platform-admin-auth";

/**
 * Relance d'une facture de prestation emise, par courriel.
 *
 * Meme patron que la relance de facture d'abonnement : la console garde la
 * permission `billing.manage` et le code personnel avant le relais ;
 * `mgs-vps` recontrole la session fraiche, la facture eligible, les
 * destinataires et l'anti-spam dans sa route, et ses refus (409, 503)
 * remontent avec leur statut et leur motif via l'enveloppe du relais.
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
    chemin: `/v1/admin/agency/factures/${encodeURIComponent(id)}/relance`,
  });
}
