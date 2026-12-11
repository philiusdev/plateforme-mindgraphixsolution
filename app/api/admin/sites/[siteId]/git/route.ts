import { exigerReauthentification } from "@/lib/admin-step-up-http";
import { proxyAdmin } from "@/lib/mgs-api/admin-proxy";
import { requirePlatformPermission } from "@/lib/platform-admin-auth";

/**
 * Actions git ciblees sur le depot d'un site : suppression d'une branche et
 * fermeture d'une pull request.
 *
 * `mgs-vps` applique les garde-fous (branche par defaut refusee) et parle a
 * GitHub. La console garde `github.manage` et la confirmation par code
 * personnel, puis relaie le corps (`delete_branch` / `close_pull_request`)
 * et les reponses `{ ok, branch }` / `{ ok, number }` attendues.
 */
export const maxDuration = 60;

export async function POST(
  request: Request,
  { params }: { params: Promise<{ siteId: string }> },
) {
  const authorization = await requirePlatformPermission(request, "github.manage");
  if ("response" in authorization) return authorization.response;

  const reauthentification = await exigerReauthentification(request, authorization.email);
  if (reauthentification) return reauthentification;

  const { siteId } = await params;
  return proxyAdmin(request, {
    chemin: `/v1/admin/sites/${encodeURIComponent(siteId)}/git`,
  });
}
