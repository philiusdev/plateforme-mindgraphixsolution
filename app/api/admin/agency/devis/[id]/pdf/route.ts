import { proxyAdmin } from "@/lib/mgs-api/admin-proxy";
import { requirePlatformPermission } from "@/lib/platform-admin-auth";

/**
 * PDF d'un devis de l'agence : relais du flux binaire vers `mgs-vps`.
 *
 * La generation du PDF, la permission `agency.view` cote service et le
 * journal vivent dans `mgs-vps`. La console garde sa garde de session puis
 * relaie en mode `brut` (patron de l'export CSV des membres) : le statut
 * d'erreur du backend est conserve en JSON, le succes est streame tel quel
 * avec le `Content-Disposition` du backend preserve.
 */
export async function GET(
  request: Request,
  context: { params: Promise<{ id: string }> },
) {
  const authorization = await requirePlatformPermission(request, "agency.view");
  if ("response" in authorization) return authorization.response;

  const { id } = await context.params;
  return proxyAdmin(request, {
    chemin: `/v1/admin/agency/devis/${encodeURIComponent(id)}/pdf`,
    brut: true,
  });
}
