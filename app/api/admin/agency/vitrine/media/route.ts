import { exigerReauthentification } from "@/lib/admin-step-up-http";
import { proxyAdmin } from "@/lib/mgs-api/admin-proxy";
import { requirePlatformPermission } from "@/lib/platform-admin-auth";

/**
 * Téléversement d'une image de la vitrine.
 *
 * Le code personnel est verifie avant le relais, comme pour la suppression
 * (`medias/route.ts`) : sans code, la garde repond 428 sans que les octets
 * soient relayes, et le rejeu client rejoue l'envoi apres saisie. La garde
 * ne lit que les en-tetes relayes, jamais le corps multipart.
 *
 * Le corps multipart est ensuite relayé octet par octet : `mgs-vps` valide
 * la taille, la signature du fichier et écrit dans son stockage S3. La
 * console ne touche plus au bucket Supabase de la vitrine.
 */
export async function POST(request: Request) {
  const authorization = await requirePlatformPermission(request, "agency.manage");
  if ("response" in authorization) return authorization.response;

  const reauthentification = await exigerReauthentification(request, authorization.email);
  if (reauthentification) return reauthentification;

  return proxyAdmin(request, {
    chemin: "/v1/admin/agency/vitrine/media",
    binaire: true,
  });
}
