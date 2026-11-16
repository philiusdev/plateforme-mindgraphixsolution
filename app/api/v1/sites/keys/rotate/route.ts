import { NextResponse } from "next/server";
import { z } from "zod";

import { authenticateSite } from "@/lib/site-auth";
import { rotaterCleApi } from "@/lib/api-keys";

const schemaRotation = z
  .object({
    label: z.string().trim().min(1).max(120).optional(),
  })
  .strict();

const SANS_CACHE = { "Cache-Control": "no-store, private" } as const;

/**
 * POST /api/v1/sites/keys/rotate
 *
 * Rotation atomique de la cle API du site authentifie : l'ancienne cle
 * active (si elle existe) est marquee remplacee dans la MEME transaction
 * que l'insertion de la nouvelle (fonction SQL rotater_cle_api_site,
 * migration 202611160003 et 202611160005). L'ancienne reste utilisable
 * pendant une grace courte (MGS_API_KEY_ROTATION_GRACE_HEURES, 24 heures
 * par defaut), puis elle est refusee. La cle en clair n'est renvoyee
 * qu'ici, une seule fois : la base n'en garde que l'empreinte SHA-256.
 */
export async function POST(request: Request) {
  try {
    const auth = await authenticateSite(request);
    if ("error" in auth) return NextResponse.json({ error: auth.error }, { status: auth.status });

    const body = await request.json().catch(() => ({}));
    const parsed = schemaRotation.safeParse(body ?? {});
    if (!parsed.success) {
      return NextResponse.json(
        { error: "Données invalides", champs: parsed.error.issues },
        { status: 400, headers: SANS_CACHE },
      );
    }

    const resultat = await rotaterCleApi(auth.supabase, {
      siteId: auth.siteId,
      tenantId: auth.tenantId,
      label: parsed.data.label ?? null,
    });
    if (!resultat.ok) {
      if (resultat.raison === "site_introuvable") {
        return NextResponse.json(
          { error: "Site introuvable." },
          { status: 404, headers: SANS_CACHE },
        );
      }
      return NextResponse.json(
        { error: "La rotation de la clé API a échoué." },
        { status: 503, headers: SANS_CACHE },
      );
    }

    // La cle en clair n'est affichee qu'une fois, ici. Elle n'est ni
    // journalisee, ni stockee : la base n'en garde que l'empreinte.
    return NextResponse.json(
      {
        ok: true,
        key: resultat.cle.key,
        keyId: resultat.cle.id,
        prefixe: resultat.cle.prefixe,
        label: resultat.cle.label,
        createdAt: resultat.cle.createdAt,
        graceAncienneCleJusquA: resultat.cle.graceJusquA,
        message: "Clé API renouvelée. L’ancienne clé entre en grâce (utilisable jusqu’à graceAncienneCleJusquA) puis sera refusée ; conservez la nouvelle, elle ne sera plus affichée.",
      },
      { headers: SANS_CACHE },
    );
  } catch (err) {
    console.error("[mgs-api-keys] Rotation impossible.", err);
    return NextResponse.json({ error: "Erreur serveur" }, { status: 500, headers: SANS_CACHE });
  }
}
