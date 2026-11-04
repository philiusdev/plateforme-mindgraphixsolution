import { NextResponse } from "next/server";
import { z } from "zod";

import { requirePlatformPermission } from "@/lib/platform-admin-auth";
import { getAdminClient } from "@/lib/supabase-admin";

const filtres = z.object({
  q: z.string().trim().max(120, "Recherche trop longue.").default(""),
  page: z.coerce.number().int().min(1).max(10_000).default(1),
});

const TAILLE_PAGE = 20;

function echapperRecherche(valeur: string) {
  return valeur
    .replace(/[,()"'`\\]/g, " ")
    .replace(/[%_]/g, (caractere) => `\\${caractere}`);
}

export async function GET(request: Request) {
  const authorization = await requirePlatformPermission(request, "agency.view");
  if ("response" in authorization) return authorization.response;

  const url = new URL(request.url);
  const parsed = filtres.safeParse({
    q: url.searchParams.get("q") ?? "",
    page: url.searchParams.get("page") ?? undefined,
  });
  if (!parsed.success) {
    return NextResponse.json({ error: parsed.error.issues[0]?.message ?? "Filtres invalides." }, { status: 400 });
  }

  const { q, page: pageDemandee } = parsed.data;
  const supabase = getAdminClient();
  const lirePage = (page: number) => {
    let requete = supabase.from("tenants").select("id,name,slug", { count: "exact" });
    if (q) {
      const motif = `%${echapperRecherche(q)}%`;
      requete = requete.or(`name.ilike.${motif},slug.ilike.${motif}`);
    }
    const debut = (page - 1) * TAILLE_PAGE;
    return requete
      .order("name", { ascending: true })
      .order("id", { ascending: true })
      .range(debut, debut + TAILLE_PAGE - 1);
  };
  const resultat = await lirePage(pageDemandee);
  if (resultat.error || resultat.count === null) {
    console.error("[mgs-agence-espaces] Lecture des espaces impossible.", resultat.error?.message);
    return NextResponse.json({ error: "Les espaces clients sont momentanément indisponibles." }, { status: 503 });
  }

  const total = resultat.count;
  const pages = Math.max(1, Math.ceil(total / TAILLE_PAGE));
  const page = Math.min(pageDemandee, pages);
  const pageFinale = page === pageDemandee ? resultat : await lirePage(page);
  if (pageFinale.error) {
    console.error("[mgs-agence-espaces] Lecture de la page finale impossible.", pageFinale.error.message);
    return NextResponse.json({ error: "La page des espaces clients est momentanément indisponible." }, { status: 503 });
  }

  return NextResponse.json({
    espaces: pageFinale.data ?? [],
    pagination: { page, taille: TAILLE_PAGE, total, pages },
  }, { headers: { "Cache-Control": "no-store, private" } });
}
