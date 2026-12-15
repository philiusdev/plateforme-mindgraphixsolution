import { exigerReauthentification } from "@/lib/admin-step-up-http";
import { proxyAdmin } from "@/lib/mgs-api/admin-proxy";
import { requirePlatformPermission } from "@/lib/platform-admin-auth";

/**
 * Comptes GitHub et Vercel personnels.
 *
 * La console ne lit plus Supabase : elle relaie vers `mgs-vps`, qui verifie le
 * jeton chez le fournisseur, le chiffre et journalise l'action. Le navigateur
 * reste sur l'origine de la console ; aucun jeton ne transite par le client.
 * La garde de session et la verification du code personnel restent ici,
 * avant le relais ; `mgs-vps` recontrole le code, la fraicheur et la
 * limitation fournisseur avant toute ecriture.
 */

const CHEMIN = "/v1/admin/development/comptes";

export async function GET(request: Request) {
  const authorization = await requirePlatformPermission(request, "development.view");
  if ("response" in authorization) return authorization.response;
  return proxyAdmin(request, {
    chemin: CHEMIN,
    search: new URL(request.url).search,
  });
}

export async function POST(request: Request) {
  const authorization = await requirePlatformPermission(request, "development.edit");
  if ("response" in authorization) return authorization.response;
  const reauthentification = await exigerReauthentification(request, authorization.email);
  if (reauthentification) return reauthentification;
  return proxyAdmin(request, { chemin: CHEMIN });
}

export async function PATCH(request: Request) {
  const authorization = await requirePlatformPermission(request, "development.edit");
  if ("response" in authorization) return authorization.response;
  const reauthentification = await exigerReauthentification(request, authorization.email);
  if (reauthentification) return reauthentification;
  return proxyAdmin(request, { chemin: CHEMIN });
}

export async function DELETE(request: Request) {
  const authorization = await requirePlatformPermission(request, "development.edit");
  if ("response" in authorization) return authorization.response;
  const reauthentification = await exigerReauthentification(request, authorization.email);
  if (reauthentification) return reauthentification;
  return proxyAdmin(request, {
    chemin: CHEMIN,
    search: new URL(request.url).search,
  });
}
