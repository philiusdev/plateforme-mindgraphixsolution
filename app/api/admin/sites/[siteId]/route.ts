import { reponseOrigineRefusee, verifierOrigineMutation } from "@/lib/admin-origines";
import { proxyAdmin } from "@/lib/mgs-api/admin-proxy";
import { requirePlatformPermission } from "@/lib/platform-admin-auth";

/**
 * Liaison d'un site existant : corriger l'adresse publique ou rattacher un
 * depot GitHub / un projet Vercel deja existants.
 *
 * `mgs-vps` (`PATCH /v1/admin/sites/{siteId}`) verifie chaque reference
 * aupres de son fournisseur avant de l'enregistrer et journalise l'ecriture ;
 * les refus 400/404/409/503 viennent de l'API et sont rendus tels quels.
 * La console garde ses verrous : origine fiable (comme les autres mutations
 * de `/api/admin`) et permission `sites.manage`. Aucun code personnel ici :
 * le contrat mgs n'en demande pas pour ce rattachement.
 */
export const maxDuration = 30;

export async function PATCH(
  request: Request,
  { params }: { params: Promise<{ siteId: string }> },
) {
  const origine = verifierOrigineMutation(request);
  if (!origine.autorise) return reponseOrigineRefusee(origine.motif);

  const authorization = await requirePlatformPermission(request, "sites.manage");
  if ("response" in authorization) return authorization.response;

  const { siteId } = await params;
  return proxyAdmin(request, {
    chemin: `/v1/admin/sites/${encodeURIComponent(siteId)}`,
  });
}
