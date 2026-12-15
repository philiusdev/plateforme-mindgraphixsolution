import { exigerReauthentification } from "@/lib/admin-step-up-http";
import { lireDimensionsImage, type DimensionsImage } from "@/lib/image-dimensions";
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
 *
 * Les dimensions reelles du fichier sont relevees sur un CLONE de la
 * requete (`request.clone().formData()`) : le corps de la requete d'origine
 * reste intact pour le relais octet par octet, frontiere comprise. Seule la
 * tete du fichier (256 Kio bornes) est lue par le parseur d'en-tetes ; un
 * echec de lecture rend la reponse d'origine sans dimensions, jamais un
 * envoi refuse pour cela.
 */
const OCTETS_DIMENSIONS_MAX = 256 * 1024;

async function dimensionsDepuisClone(request: Request): Promise<DimensionsImage | null> {
  try {
    const formulaire = await request.clone().formData();
    const fichier = formulaire.get("fichier");
    if (!(fichier instanceof File)) return null;
    const octets = new Uint8Array(
      await fichier.slice(0, OCTETS_DIMENSIONS_MAX).arrayBuffer(),
    );
    return lireDimensionsImage(octets);
  } catch {
    return null;
  }
}

export async function POST(request: Request) {
  const authorization = await requirePlatformPermission(request, "agency.manage");
  if ("response" in authorization) return authorization.response;

  const reauthentification = await exigerReauthentification(request, authorization.email);
  if (reauthentification) return reauthentification;

  const dimensionsImage = await dimensionsDepuisClone(request);

  const reponse = await proxyAdmin(request, {
    chemin: "/v1/admin/agency/vitrine/media",
    binaire: true,
  });
  if (!dimensionsImage || !reponse.ok) return reponse;

  const corps = (await reponse.clone().json().catch(() => null)) as Record<string, unknown> | null;
  if (!corps || typeof corps !== "object" || Array.isArray(corps)) return reponse;
  return Response.json(
    { ...corps, dimensionsImage },
    { status: reponse.status, headers: { "cache-control": "no-store, private" } },
  );
}
