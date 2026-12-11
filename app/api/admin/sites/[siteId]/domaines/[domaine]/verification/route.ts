import { proxyAdmin } from "@/lib/mgs-api/admin-proxy";
import { requirePlatformPermission } from "@/lib/platform-admin-auth";

/**
 * Relance la verification d'un domaine personnalise.
 *
 * Operation idempotente de lecture et de controle, ouverte a `vercel.view`
 * comme avant : `mgs-vps` re-controle les enregistrements exiges par Vercel
 * et rend `{ verified, verification }` a `operations-site.tsx`.
 */
export const maxDuration = 60;

export async function POST(
  request: Request,
  { params }: { params: Promise<{ siteId: string; domaine: string }> },
) {
  const authorization = await requirePlatformPermission(request, "vercel.view");
  if ("response" in authorization) return authorization.response;

  const { siteId, domaine } = await params;
  return proxyAdmin(request, {
    chemin: `/v1/admin/sites/${encodeURIComponent(siteId)}/domaines/${encodeURIComponent(domaine)}/verification`,
  });
}
