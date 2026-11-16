import { NextResponse } from "next/server";

import { getAdminClient } from "@/lib/supabase-admin";

/**
 * Lecture publique du contenu de la vitrine MGS.
 *
 * Cette route est volontairement publique : chaque champ qu'elle rend est
 * destine au site vitrine. Les ecritures restent reservees a la console admin;
 * aucun autre contenu de l'agence, client ou facturation n'est expose ici.
 *
 * Depuis la migration 202611160005, la table porte aussi `draft_content`
 * (travail en cours de l'editeur). Cette route ne selectionne QUE `content`
 * et `updated_at` : le brouillon n'est jamais lisible publiquement, et toute
 * premiere tentative de l'ajouter ici serait une fuite de contenu non publie.
 */
export const dynamic = "force-dynamic";

export async function GET() {
  const { data, error } = await getAdminClient()
    .from("agency_site_content")
    .select("content,updated_at")
    .eq("id", true)
    .maybeSingle();

  if (error) {
    console.error("[mgs-vitrine] Contenu public illisible.", error.message);
    return NextResponse.json(
      { error: "Le contenu de la vitrine est momentanément indisponible." },
      { status: 503, headers: { "Cache-Control": "no-store" } },
    );
  }

  return NextResponse.json(
    {
      content:
        data?.content && typeof data.content === "object" && !Array.isArray(data.content)
          && Object.keys(data.content).length > 0
          ? data.content
          : null,
      updated_at: data?.updated_at ?? null,
    },
    { headers: { "Cache-Control": "public, s-maxage=30, stale-while-revalidate=60" } },
  );
}
