import { exigerReauthentification } from "@/lib/admin-step-up-http";
import { proxyAdmin } from "@/lib/mgs-api/admin-proxy";
import { requirePlatformPermission } from "@/lib/platform-admin-auth";

/**
 * Invitation d'une personne sur un espace client.
 *
 * `mgs-vps` vérifie l'espace, choisit le site HTTPS, ne stocke que l'empreinte
 * du jeton et refuse explicitement si aucun fournisseur e-mail n'est configuré.
 * La console ne peut plus annoncer un envoi qui n'a pas eu lieu.
 */
export async function POST(request: Request) {
  const authorization = await requirePlatformPermission(request, "clients.manage");
  if ("response" in authorization) return authorization.response;

  const reauthentification = await exigerReauthentification(request, authorization.email);
  if (reauthentification) return reauthentification;

  return proxyAdmin(request, { chemin: "/v1/admin/membres/inviter" });
}
