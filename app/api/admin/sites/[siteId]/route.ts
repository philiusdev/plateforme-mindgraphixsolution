import { reponseOrigineRefusee, verifierOrigineMutation } from "@/lib/admin-origines";
import { exigerReauthentification } from "@/lib/admin-step-up-http";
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
 * de `/api/admin`), permission `sites.manage` et confirmation par code
 * personnel avant le relais, comme `mgs-vps` l'exige (428 sans code).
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

  const reauthentification = await exigerReauthentification(request, authorization.email);
  if (reauthentification) return reauthentification;

  const { siteId } = await params;
  return proxyAdmin(request, {
    chemin: `/v1/admin/sites/${encodeURIComponent(siteId)}`,
  });
}
