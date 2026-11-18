import { NextResponse } from "next/server";
import { z } from "zod";

import { journaliserAction } from "@/lib/admin-journal";
import { requirePlatformPermission } from "@/lib/platform-admin-auth";
import { getAdminClient } from "@/lib/supabase-admin";

export const maxDuration = 30;

const SANS_CACHE = { "Cache-Control": "no-store, private" } as const;

const COLONNES =
  "id,author_email,categorie,titre,description,statut,created_at,resolved_at,resolved_by";

type PropositionLigne = {
  id: string;
  author_email: string;
  categorie: string;
  titre: string;
  description: string;
  statut: string;
  created_at: string;
  resolved_at: string | null;
  resolved_by: string | null;
};

const schemaId = z.string().uuid();

/** Le proprietaire tranche ; il ne repasse pas une ligne en « ouverte » depuis ici. */
const resolutionSchema = z.object({
  statut: z.enum(["traitee", "refusee"]),
});

/** `42P01` / `PGRST205` : la table n'existe pas encore sur cet environnement. */
function migrationAbsente(code: string | undefined): boolean {
  return code === "42P01" || code === "PGRST205";
}

/**
 * PATCH /api/admin/propositions/[id]
 *
 * Reservee au compte proprietaire : la garde demandee est `platform_admins.manage`,
 * que seul le role `owner` autorise. Elle permet uniquement de faire passer une
 * proposition en `traitee` ou `refusee`, en posant `resolved_at` et `resolved_by`
 * sur la ligne — jamais de modifier le contenu de la proposition.
 *
 * Un identifiant inconnu repond 404, indiscernable d'une proposition deja
 * supprimee : la route ne confirme pas l'existence de ce qu'elle ne peut pas
 * montrer.
 */
export async function PATCH(
  request: Request,
  contexte: { params: Promise<{ id: string }> },
) {
  const authorization = await requirePlatformPermission(request, "platform_admins.manage");
  if ("response" in authorization) return authorization.response;

  const { id } = await contexte.params;
  const identifiant = schemaId.safeParse(id);
  if (!identifiant.success) {
    return NextResponse.json(
      { error: "Identifiant de proposition invalide." },
      { status: 400, headers: SANS_CACHE },
    );
  }

  const parsed = resolutionSchema.safeParse(await request.json().catch(() => null));
  if (!parsed.success) {
    return NextResponse.json(
      { error: "Statut invalide : « traitee » ou « refusee » attendus." },
      { status: 400, headers: SANS_CACHE },
    );
  }

  let admin: ReturnType<typeof getAdminClient>;
  try {
    admin = getAdminClient();
  } catch (erreur) {
    console.error("[mgs-propositions] Stockage indisponible.", erreur);
    return NextResponse.json(
      { error: "Les propositions de corrections ne sont pas configurées." },
      { status: 503, headers: SANS_CACHE },
    );
  }

  const { data: existante, error: lectureErreur } = await admin
    .from("admin_suggestions_corrections")
    .select("id,statut")
    .eq("id", identifiant.data)
    .maybeSingle();
  if (lectureErreur) {
    if (migrationAbsente(lectureErreur.code)) {
      return NextResponse.json(
        { error: "La migration 202611180004 n’est pas encore appliquée." },
        { status: 503, headers: SANS_CACHE },
      );
    }
    console.error("[mgs-propositions] Lecture de la proposition impossible.", { code: lectureErreur.code });
    return NextResponse.json(
      { error: "La proposition est momentanément indisponible." },
      { status: 503, headers: SANS_CACHE },
    );
  }
  if (!existante) {
    return NextResponse.json(
      { error: "Proposition introuvable." },
      { status: 404, headers: SANS_CACHE },
    );
  }

  const { data, error } = await admin
    .from("admin_suggestions_corrections")
    .update({
      statut: parsed.data.statut,
      resolved_at: new Date().toISOString(),
      resolved_by: authorization.email,
    })
    .eq("id", identifiant.data)
    .select(COLONNES)
    .single();
  if (error) {
    if (migrationAbsente(error.code)) {
      return NextResponse.json(
        { error: "La migration 202611180004 n’est pas encore appliquée." },
        { status: 503, headers: SANS_CACHE },
      );
    }
    console.error("[mgs-propositions] Décision sur la proposition impossible.", { code: error.code });
    return NextResponse.json(
      { error: "La décision n’a pas pu être enregistrée." },
      { status: 503, headers: SANS_CACHE },
    );
  }

  const proposition = data as PropositionLigne;
  // Trace generique : le verbe et les deux statuts suffisent a l'audit ; le
  // contenu de la proposition n'y entre pas.
  await journaliserAction(admin, authorization.email, {
    action: "proposition_traitee",
    cible: "admin_suggestions_corrections",
    cible_id: proposition.id,
    avant: { statut: (existante as { statut?: string }).statut ?? null },
    apres: { statut: proposition.statut },
    detail: null,
  });

  return NextResponse.json({ proposition }, { headers: SANS_CACHE });
}
