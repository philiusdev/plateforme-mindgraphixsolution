import { exigerReauthentification } from "@/lib/admin-step-up-http";
import { proxyAdmin } from "@/lib/mgs-api/admin-proxy";
import { requirePlatformPermission } from "@/lib/platform-admin-auth";

/**
 * Domaines personnalises d'un site client.
 *
 * `mgs-vps` lit et modifie les domaines du projet Vercel du site. La console
 * garde la permission `vercel.view` en lecture et `sites.manage` plus la
 * confirmation par code personnel en ajout, puis relaie le corps
 * (`{ name }`) et la reponse (`{ domaines }`, ou `{ domaine, verification }`
 * en 201) que consomme `components/admin/operations-site.tsx`.
 */
export const maxDuration = 60;

export async function GET(
  request: Request,
  { params }: { params: Promise<{ siteId: string }> },
) {
  const authorization = await requirePlatformPermission(request, "vercel.view");
  if ("response" in authorization) return authorization.response;

  const { siteId } = await params;
  return proxyAdmin(request, {
    chemin: `/v1/admin/sites/${encodeURIComponent(siteId)}/domaines`,
  });
}

export async function POST(
  request: Request,
  { params }: { params: Promise<{ siteId: string }> },
) {
  const authorization = await requirePlatformPermission(request, "sites.manage");
  if ("response" in authorization) return authorization.response;

  const reauthentification = await exigerReauthentification(request, authorization.email);
  if (reauthentification) return reauthentification;

  const { siteId } = await params;
  return proxyAdmin(request, {
    chemin: `/v1/admin/sites/${encodeURIComponent(siteId)}/domaines`,
  });
}
