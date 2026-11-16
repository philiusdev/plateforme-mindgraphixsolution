import { NextResponse } from "next/server";
import { z } from "zod";

import { authenticateSite } from "@/lib/site-auth";
import { listerClesSite, rotaterCleApi } from "@/lib/api-keys";

const SANS_CACHE = { "Cache-Control": "no-store, private" } as const;

const schemaCreer = z
  .object({
    label: z.string().trim().min(1).max(120).optional(),
  })
  .strict();

/**
 * GET /api/v1/api-keys - Liste des cles API du site authentifie
 *
 * Ne renvoie QUE les cles du site porte par l'authentification : jamais
 * celles des autres espaces, jamais le hash, jamais la cle en clair. Une
 * cle en cours de grace (ancienne cle remplacee) apparait avec
 * statut = "remplacee" et graceUntil renseigne.
 */
export async function GET(request: Request) {
  try {
    const auth = await authenticateSite(request);
    if ("error" in auth) return NextResponse.json({ error: auth.error }, { status: auth.status });

    const { cles, error } = await listerClesSite(auth.supabase, auth.siteId);
    if (error) {
      return NextResponse.json(
        { error: "Les clés API de ce site sont momentanément indisponibles." },
        { status: 503, headers: SANS_CACHE },
      );
    }

    return NextResponse.json(
      {
        cles: cles.map((cle) => ({
          id: cle.id,
          label: cle.label,
          prefixe: cle.prefixe,
          active: cle.active,
          statut: cle.statut,
          createdAt: cle.createdAt,
          revokedAt: cle.revokedAt,
          replacedAt: cle.replacedAt,
          graceUntil: cle.graceUntil,
          lastUsedAt: cle.lastUsedAt,
          compteurUtilisation: cle.compteurUtilisation,
        })),
      },
      { headers: SANS_CACHE },
    );
  } catch (err) {
    console.error("[mgs-api-keys] Liste des cles impossible.", err);
    return NextResponse.json({ error: "Erreur serveur" }, { status: 500, headers: SANS_CACHE });
  }
}

/**
 * POST /api/v1/api-keys - Creer (renouveler) la cle API du site
 *
 * Un site a une seule cle active : « creer » revient a tourner. L'ancienne
 * cle active est marquee remplacee et reste utilisable pendant une grace
 * courte (MGS_API_KEY_ROTATION_GRACE_HEURES heures, 24 par defaut) ; la
 * nouvelle cle n'est renvoyee que dans cette reponse, une seule fois — la
 * base n'en garde que l'empreinte.
 */
export async function POST(request: Request) {
  try {
    const auth = await authenticateSite(request);
    if ("error" in auth) return NextResponse.json({ error: auth.error }, { status: auth.status });

    const body = await request.json().catch(() => ({}));
    const parsed = schemaCreer.safeParse(body ?? {});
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
      return NextResponse.json({ error: "La création de clé API a échoué." }, { status: 503, headers: SANS_CACHE });
    }

    // La cle en clair n'est affichee qu'ici, une fois. Elle n'est ni
    // journalisee, ni stockee, ni recuperable apres coup.
    return NextResponse.json(
      {
        ok: true,
        key: resultat.cle.key,
        keyId: resultat.cle.id,
        prefixe: resultat.cle.prefixe,
        label: resultat.cle.label,
        createdAt: resultat.cle.createdAt,
        graceAncienneCleJusquA: resultat.cle.graceJusquA,
        message: "Clé API créée. L’ancienne clé reste utilisable pendant la grâce ; conservez la nouvelle, elle ne sera plus affichée.",
      },
      { headers: SANS_CACHE },
    );
  } catch (err) {
    console.error("[mgs-api-keys] Création de clé impossible.", err);
    return NextResponse.json({ error: "Erreur serveur" }, { status: 500, headers: SANS_CACHE });
  }
}
