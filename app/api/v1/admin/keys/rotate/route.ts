import { NextResponse } from "next/server";
import { z } from "zod";

import { authenticateSite } from "@/lib/site-auth";
import { rotaterCleApi } from "@/lib/api-keys";

const SANS_CACHE = { "Cache-Control": "no-store, private" } as const;

const schemaCorps = z
  .object({
    // Ignore d'un eventuel appel historique : la cle tournee est toujours
    // celle du site authentifie, jamais celle d'un autre espace.
    keyId: z.string().uuid().optional(),
    label: z.string().trim().min(1).max(120).optional(),
  })
  .strict();

/**
 * POST /api/v1/admin/keys/rotate
 *
 * Tourne la cle API du SITE AUTHENTIFIE — et uniquement la sienne. Un corps
 * eventuel `{ keyId }` n'etend jamais la portee : la cle existe toujours au
 * nom de `auth.siteId`, et l'operation est atomique (`rotater_cle_api_site`).
 * L'ancienne cle reste utilisable pendant la grace (MGS_API_KEY_ROTATION_GRACE_HEURES,
 * 24 h par defaut), puis elle est refusee. La nouvelle cle n'est renvoyee que
 * dans cette reponse, une seule fois.
 *
 * Remplace la version fail-closed qui acceptait n'importe quel keyId : un
 * site ne peut pas et ne pourra jamais tourner la cle d'un autre site.
 */
export async function POST(request: Request) {
  const auth = await authenticateSite(request);
  if ("error" in auth) return NextResponse.json({ error: auth.error }, { status: auth.status });

  const body = await request.json().catch(() => ({}));
  const parsed = schemaCorps.safeParse(body ?? {});
  if (!parsed.success) {
    return NextResponse.json({ error: "Données invalides", champs: parsed.error.issues }, { status: 400, headers: SANS_CACHE });
  }

  const resultat = await rotaterCleApi(auth.supabase, {
    siteId: auth.siteId,
    tenantId: auth.tenantId,
    label: parsed.data.label ?? null,
  });
  if (!resultat.ok) {
    if (resultat.raison === "site_introuvable") {
      return NextResponse.json({ error: "Site introuvable." }, { status: 404, headers: SANS_CACHE });
    }
    return NextResponse.json({ error: "Échec de la rotation." }, { status: 503, headers: SANS_CACHE });
  }

  // La cle en clair n'est renvoyee qu'ici, une fois : jamais journalisee,
  // jamais stockee, jamais re-affichee.
  return NextResponse.json(
    {
      ok: true,
      message: "Clé API renouvelée. L’ancienne clé entre en grâce puis sera refusée.",
      newKey: resultat.cle.key,
      keyId: resultat.cle.id,
      prefixe: resultat.cle.prefixe,
      graceAncienneCleJusquA: resultat.cle.graceJusquA,
    },
    { headers: SANS_CACHE },
  );
}
