import { exigerReauthentification } from "@/lib/admin-step-up-http";
import { proxyAdmin } from "@/lib/mgs-api/admin-proxy";
import { requirePlatformPermission } from "@/lib/platform-admin-auth";

/**
 * Réinitialisation du code personnel d'un administrateur bloqué.
 *
 * `mgs-vps` vérifie que l'acteur possède `platform_admins.manage`, présente
 * son propre code, et que le compte cible est réellement verrouillé. La
 * console ne peut plus remplacer une empreinte sans ces trois conditions.
 */
export async function POST(request: Request) {
  const authorization = await requirePlatformPermission(request, "platform_admins.manage");
  if ("response" in authorization) return authorization.response;

  const reauthentification = await exigerReauthentification(request, authorization.email);
  if (reauthentification) return reauthentification;

  return proxyAdmin(request, { chemin: "/v1/admin/security-phrase/reset" });
}
