import { exigerReauthentification } from "@/lib/admin-step-up-http";
import { proxyAdmin } from "@/lib/mgs-api/admin-proxy";
import { requirePlatformPermission } from "@/lib/platform-admin-auth";

/**
 * Encaissement au comptoir avec preuve.
 *
 * Le fichier arrive en base64 dans le JSON : le relais texte suffit. `mgs-vps`
 * décode, vérifie la taille et la signature, écrit la preuve et marque la
 * facture payée dans la même transaction, après permission et session fraîche.
 */
export async function POST(request: Request) {
  const authorization = await requirePlatformPermission(request, "billing.manage");
  if ("response" in authorization) return authorization.response;

  const reauthentification = await exigerReauthentification(request, authorization.email);
  if (reauthentification) return reauthentification;

  return proxyAdmin(request, {
    chemin: "/v1/admin/agency/facturation/preuves/comptoir",
  });
}
