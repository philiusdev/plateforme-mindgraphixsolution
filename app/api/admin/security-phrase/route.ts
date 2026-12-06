import { proxyAdmin } from "@/lib/mgs-api/admin-proxy";
import { requirePlatformPermission } from "@/lib/platform-admin-auth";

/**
 * Code personnel de confirmation.
 *
 * La creation, la modification et la lecture du statut vivent dans `mgs-vps`.
 * La console ne conserve plus aucune empreinte : le sel et le hash scrypt
 * quittent Supabase avec les deux comptes deja configures.
 */
export async function GET(request: Request) {
  const authorization = await requirePlatformPermission(request, "dashboard.view");
  if ("response" in authorization) return authorization.response;

  return proxyAdmin(request, { chemin: "/v1/admin/security-phrase" });
}

export async function POST(request: Request) {
  const authorization = await requirePlatformPermission(request, "dashboard.view");
  if ("response" in authorization) return authorization.response;

  return proxyAdmin(request, { chemin: "/v1/admin/security-phrase" });
}

export async function PATCH(request: Request) {
  const authorization = await requirePlatformPermission(request, "dashboard.view");
  if ("response" in authorization) return authorization.response;

  // L'ancien code est dans `x-admin-security-phrase` ; `mgs-vps` le verifie
  // dans la meme requete que l'ecriture du nouveau.
  return proxyAdmin(request, { chemin: "/v1/admin/security-phrase" });
}
