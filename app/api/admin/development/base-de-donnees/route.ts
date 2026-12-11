import { proxyAdmin } from "@/lib/mgs-api/admin-proxy";
import { exigerReauthentification } from "@/lib/admin-step-up-http";
import { requirePlatformPermission } from "@/lib/platform-admin-auth";

/**
 * Pilotage de la base de production : relaye vers le stub mgs.
 *
 * `mgs-vps` expose `/v1/admin/development/base-de-donnees` en refus
 * explicite `503 SOURCE_INDISPONIBLE` : aucun equivalent fonctionnel des
 * workflows GitHub de production n'y est porte. La console conserve ses
 * gardes (GET : `development.view` ; POST : `production.deploy` + code
 * personnel), puis relaie : aucun workflow n'est lance, aucun journal
 * Supabase n'est ecrit et le navigateur recoit le `503` de mgs tel quel,
 * jamais un succes simule. Le composant de la carte continue donc
 * d'afficher une erreur explicite plutot qu'un etat invente.
 */

export const maxDuration = 60;

const CHEMIN = "/v1/admin/development/base-de-donnees";

export async function GET(request: Request) {
  const authorization = await requirePlatformPermission(request, "development.view");
  if ("response" in authorization) return authorization.response;
  return proxyAdmin(request, {
    chemin: CHEMIN,
    search: new URL(request.url).search,
  });
}

export async function POST(request: Request) {
  const authorization = await requirePlatformPermission(request, "production.deploy");
  if ("response" in authorization) return authorization.response;

  const reauthentification = await exigerReauthentification(request, authorization.email);
  if (reauthentification) return reauthentification;

  return proxyAdmin(request, { chemin: CHEMIN });
}
