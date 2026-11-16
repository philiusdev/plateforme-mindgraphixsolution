import { NextResponse } from "next/server";
import { z } from "zod";

import { journaliserAction } from "@/lib/admin-journal";
import { extraireNomSite, rotaterCleApi } from "@/lib/api-keys";
import { requirePlatformAdmin } from "@/lib/platform-admin-auth";
import { getAdminClient } from "@/lib/supabase-admin";

const ENTETES = { "Cache-Control": "no-store, private" } as const;
const TAILLE_CORPS_MAX = 4 * 1024;

/**
 * Rotation d'une cle API d'un site, declenchee depuis la console.
 *
 * Deux confirmations independantes sont exigees dans le corps (confirmation ×2) :
 *
 *   - `confirmation: true` — la case « je comprends que l'ancienne cle sera
 *     remplacee » ;
 *   - `confirmationSite` — le nom exact du site, tape a la main.
 *
 * Tant que les deux preuves ne concordent pas avec le site porteur de la cle,
 * rien n'est ecrit : une cle non identifiee ou deja revoquee ne subit aucun
 * effet. La rotation elle-meme (remplacement de l'ancienne cle et insertion
 * de la nouvelle) est atomique via la fonction SQL `rotater_cle_api_site`.
 * L'ancienne cle n'est pas revoquee immediatement : elle est marquee
 * remplacee et reste utilisable pendant une grace courte
 * (MGS_API_KEY_ROTATION_GRACE_HEURES, 24 heures par defaut), puis refusee
 * comme une cle revoquee.
 *
 * La nouvelle cle n'est montree nulle part : la reponse ne transporte ni le
 * secret ni son empreinte, seulement le prefixe public. Le site obtiendra
 * une cle utilisable en renouvelant la sienne (POST /api/v1/sites/keys/rotate,
 * avec ses identifiants de site), ou devra attendre une provision future.
 */
const schema = z.object({
  cleId: z.string().uuid(),
  confirmation: z.literal(true),
  confirmationSite: z.string().trim().min(1).max(120),
}).strict();

function reponse(message: string, status: number, code?: string) {
  return NextResponse.json(
    { error: message, ...(code ? { code } : {}) },
    { status, headers: ENTETES },
  );
}

export async function POST(request: Request) {
  // Rotation = action sensible : owner et administrateur uniquement.
  const autorisation = await requirePlatformAdmin(request, "administrator");
  if ("response" in autorisation) {
    autorisation.response.headers.set("cache-control", "no-store, private");
    return autorisation.response;
  }

  let brut: string;
  try {
    brut = await request.text();
  } catch {
    return reponse("La requête est illisible.", 400);
  }
  if (brut.length > TAILLE_CORPS_MAX) {
    return reponse("La requête dépasse la taille maximale autorisée.", 413);
  }
  let json: unknown;
  try {
    json = brut ? JSON.parse(brut) : null;
  } catch {
    return reponse("Le corps JSON est invalide.", 400);
  }
  const corps = schema.safeParse(json);
  if (!corps.success) {
    return reponse("Requête invalide : une rotation exige la double confirmation.", 400);
  }

  let admin: ReturnType<typeof getAdminClient>;
  try {
    admin = getAdminClient();
  } catch {
    return reponse("Le centre de sécurité n’est pas configuré sur ce déploiement.", 503, "ROTATION_NON_CONFIGURABLE");
  }

  // La cle visee est chargee avant toute ecriture. Introuvable ou deja
  // remplacee/revoquee : aucun effet, on repond sans rien modifier.
  const { data: cle, error: erreurLecture } = await admin
    .from("api_keys")
    .select("id,site_id,tenant_id,label,key_id_encrypted,active,revoked_at,site:sites(name)")
    .eq("id", corps.data.cleId)
    .maybeSingle();
  if (erreurLecture) {
    console.error("[mgs-admin-cles-api] Lecture de la clé impossible.", {
      code: typeof erreurLecture.code === "string" ? erreurLecture.code : undefined,
    });
    return reponse("La clé API est momentanément indisponible.", 503);
  }
  if (!cle) {
    return reponse("Clé API introuvable. Aucune action n’a été effectuée.", 404, "CLE_API_INTROUVABLE");
  }
  if (!cle.active || cle.revoked_at) {
    return reponse("Cette clé n’est plus en vigueur (déjà remplacée ou révoquée). Aucune action n’a été effectuée.", 409, "CLE_API_DEJA_REVOQUEE");
  }

  const nomSite = extraireNomSite(cle.site);
  if (typeof nomSite !== "string" || corps.data.confirmationSite !== nomSite) {
    return reponse("Le nom du site ne correspond pas. Aucune action n’a été effectuée.", 400, "CONFIRMATION_SITE_DIFFERENTE");
  }

  const siteId = String(cle.site_id);
  const tenantId = String(cle.tenant_id);
  const prefixeAvant = typeof cle.key_id_encrypted === "string" ? cle.key_id_encrypted : null;

  // Rotation atomique : l'ancienne cle active est marquee remplacee (grace)
  // et la nouvelle est inseree dans la meme transaction (rotater_cle_api_site).
  const resultat = await rotaterCleApi(admin, {
    siteId,
    tenantId,
    label: typeof cle.label === "string" && cle.label.trim() ? cle.label : null,
  });
  if (!resultat.ok) {
    if (resultat.raison === "site_introuvable") {
      return reponse("Site introuvable. Aucune action n’a été effectuée.", 404, "SITE_INTROUVABLE");
    }
    return reponse("La rotation de la clé API a échoué.", 503, "ROTATION_REFUSEE");
  }

  await journaliserAction(admin, autorisation.email, {
    action: "cle_api_site_rotationnee",
    cible: "api_keys",
    cible_id: cle.id,
    avant: { active: true, prefixe: prefixeAvant, site_id: siteId },
    apres: {
      active: false,
      statut: "remplacee",
      nouvelle_cle_id: resultat.cle.id,
      prefixe: resultat.cle.prefixe,
      grace_until: resultat.cle.graceJusquA,
    },
    detail: {
      site_id: siteId,
      tenant_id: tenantId,
      site_name: nomSite,
      cle_id_revoquee: cle.id,
    },
  });

  // La reponse ne porte volontairement ni le secret ni son empreinte.
  return NextResponse.json({
    ok: true,
    cle: {
      id: resultat.cle.id,
      siteId,
      tenantId,
      prefixe: resultat.cle.prefixe,
      createdAt: resultat.cle.createdAt,
    },
    message:
      "L’ancienne clé est remplacée (elle reste utilisable pendant la grâce, puis sera refusée) et une nouvelle clé a été créée. La nouvelle clé n’est montrée nulle part ; le site la renouvellera avec ses identifiants (POST /api/v1/sites/keys/rotate).",
  }, { headers: ENTETES });
}
