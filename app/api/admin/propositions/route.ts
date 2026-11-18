import { NextResponse } from "next/server";
import { z } from "zod";

import { journaliserAction } from "@/lib/admin-journal";
import { ADMIN_PROPRIETAIRE_EMAIL } from "@/lib/admin-security-phrase";
import { requirePlatformPermission } from "@/lib/platform-admin-auth";
import { getAdminClient } from "@/lib/supabase-admin";

export const maxDuration = 30;

const SANS_CACHE = { "Cache-Control": "no-store, private" } as const;

/** Les cinq categories acceptees, dans l'ordre d'affichage du select. */
const CATEGORIES = ["défaut", "incohérence", "confusion", "manquante", "autre"] as const;

const COLONNES =
  "id,author_email,categorie,titre,description,statut,created_at,resolved_at,resolved_by";

/** Une ligne telle que la console la lit. `author_email` part entier chez le proprietaire. */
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

/** Fenetre de lecture : la liste de la console n'a pas besoin d'archives illimitees. */
const LIMITE_LIGNES = 200;

const propositionSchema = z.object({
  categorie: z.enum(CATEGORIES, { error: "Catégorie inconnue." }),
  titre: z
    .string({ error: "Titre requis." })
    .trim()
    .min(3, "Titre trop court (3 caractères minimum).")
    .max(140, "Titre trop long (140 caractères maximum)."),
  description: z
    .string({ error: "Description requise." })
    .trim()
    .min(10, "Description trop courte (10 caractères minimum).")
    .max(4000, "Description trop longue (4000 caractères maximum)."),
});

/** `42P01` / `PGRST205` : la table n'existe pas encore sur cet environnement. */
function migrationAbsente(code: string | undefined): boolean {
  return code === "42P01" || code === "PGRST205";
}

function clientAdmin() {
  try {
    return getAdminClient();
  } catch (erreur) {
    console.error("[mgs-propositions] Stockage indisponible.", erreur);
    return null;
  }
}

/**
 * GET /api/admin/propositions
 *
 * La console lit ici les propositions de corrections. Deux portees distinctes,
 * decidees par le serveur et non par l'ecran :
 *
 *   - le compte proprietaire (Philippe) recoit toutes les lignes, auteurs
 *     compris ;
 *   - tout autre administrateur du registre recoit ses propres lignes, et un
 *     `total` — le nombre global de propositions, sans texte ni auteur pour
 *     les autres. Un administrateur peut savoir qu'il existe des propositions
 *     sans lire ce qu'elles disent.
 *
 * La garde `dashboard.view` suffit : aucun secret n'est livre, seulement des
 * remontes de travail.
 */
export async function GET(request: Request) {
  const authorization = await requirePlatformPermission(request, "dashboard.view");
  if ("response" in authorization) return authorization.response;

  const estProprietaire = authorization.email === ADMIN_PROPRIETAIRE_EMAIL;
  const admin = clientAdmin();
  if (!admin) {
    return NextResponse.json(
      { error: "Les propositions de corrections ne sont pas configurées." },
      { status: 503, headers: SANS_CACHE },
    );
  }

  if (estProprietaire) {
    const { data, error, count } = await admin
      .from("admin_suggestions_corrections")
      .select(COLONNES, { count: "exact" })
      .order("created_at", { ascending: false })
      .limit(LIMITE_LIGNES);
    if (error) {
      if (migrationAbsente(error.code)) {
        return NextResponse.json(
          { error: "La migration 202611180004 n’est pas encore appliquée." },
          { status: 503, headers: SANS_CACHE },
        );
      }
      console.error("[mgs-propositions] Lecture des propositions impossible.", { code: error.code });
      return NextResponse.json(
        { error: "Les propositions de corrections sont momentanément indisponibles." },
        { status: 503, headers: SANS_CACHE },
      );
    }
    const propositions = (data ?? []) as PropositionLigne[];
    return NextResponse.json(
      { propositions, total: count ?? propositions.length, est_proprietaire: true },
      { headers: SANS_CACHE },
    );
  }

  // Compte non proprietaire : ses lignes, et le total global — jamais le
  // contenu des autres.
  const [lignes, global] = await Promise.all([
    admin
      .from("admin_suggestions_corrections")
      .select(COLONNES)
      .eq("author_email", authorization.email)
      .order("created_at", { ascending: false })
      .limit(LIMITE_LIGNES),
    admin
      .from("admin_suggestions_corrections")
      .select("id", { count: "exact", head: true }),
  ]);
  if (lignes.error) {
    if (migrationAbsente(lignes.error.code)) {
      return NextResponse.json(
        { error: "La migration 202611180004 n’est pas encore appliquée." },
        { status: 503, headers: SANS_CACHE },
      );
    }
    console.error("[mgs-propositions] Lecture des propositions impossible.", { code: lignes.error.code });
    return NextResponse.json(
      { error: "Les propositions de corrections sont momentanément indisponibles." },
      { status: 503, headers: SANS_CACHE },
    );
  }
  if (global.error) {
    if (migrationAbsente(global.error.code)) {
      return NextResponse.json(
        { error: "La migration 202611180004 n’est pas encore appliquée." },
        { status: 503, headers: SANS_CACHE },
      );
    }
    console.error("[mgs-propositions] Comptage global impossible.", { code: global.error.code });
    return NextResponse.json(
      { error: "Les propositions de corrections sont momentanément indisponibles." },
      { status: 503, headers: SANS_CACHE },
    );
  }

  return NextResponse.json(
    {
      propositions: (lignes.data ?? []) as PropositionLigne[],
      total: global.count ?? 0,
      est_proprietaire: false,
    },
    { headers: SANS_CACHE },
  );
}

/**
 * POST /api/admin/propositions
 *
 * Tout administrateur du registre peut soumettre une proposition. La garde
 * `dashboard.view` suffit et c'est voulu : une remontee de travail n'est pas
 * une operation sensible — aucun code de securite n'est demande. Le statut
 * est force a `ouverte` par le serveur, jamais accepte du corps.
 */
export async function POST(request: Request) {
  const authorization = await requirePlatformPermission(request, "dashboard.view");
  if ("response" in authorization) return authorization.response;

  const parsed = propositionSchema.safeParse(await request.json().catch(() => null));
  if (!parsed.success) {
    return NextResponse.json(
      { error: parsed.error.issues[0]?.message ?? "Proposition invalide." },
      { status: 400, headers: SANS_CACHE },
    );
  }

  const admin = clientAdmin();
  if (!admin) {
    return NextResponse.json(
      { error: "Les propositions de corrections ne sont pas configurées." },
      { status: 503, headers: SANS_CACHE },
    );
  }

  const { data, error } = await admin
    .from("admin_suggestions_corrections")
    .insert({
      author_email: authorization.email,
      categorie: parsed.data.categorie,
      titre: parsed.data.titre,
      description: parsed.data.description,
      statut: "ouverte",
    })
    .select(COLONNES)
    .single();
  if (error) {
    if (migrationAbsente(error.code)) {
      return NextResponse.json(
        { error: "La migration 202611180004 n’est pas encore appliquée." },
        { status: 503, headers: SANS_CACHE },
      );
    }
    console.error("[mgs-propositions] Enregistrement de la proposition impossible.", { code: error.code });
    return NextResponse.json(
      { error: "La proposition n’a pas pu être enregistrée." },
      { status: 503, headers: SANS_CACHE },
    );
  }

  const proposition = data as PropositionLigne;
  // Trace generique : la categorie et l'auteur suffisent a relire qui a
  // propose quoi ; le contenu (titre, description) n'entre pas au journal.
  await journaliserAction(admin, authorization.email, {
    action: "proposition_soumise",
    cible: "admin_suggestions_corrections",
    cible_id: proposition.id,
    avant: null,
    apres: { statut: "ouverte", categorie: proposition.categorie },
    detail: null,
  });

  return NextResponse.json({ proposition }, { status: 201, headers: SANS_CACHE });
}
