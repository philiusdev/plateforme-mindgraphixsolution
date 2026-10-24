import { NextResponse } from "next/server";
import { z } from "zod";

import { authenticateSite } from "@/lib/site-auth";
import { compterEvenementsParType } from "@/lib/analytics/tracker";
import { genererRapportActivite, exporterRapportCSV } from "@/lib/analytics/reports";
import { getAdminClient } from "@/lib/supabase-admin";

const schemaQuery = z.object({
  dateDebut: z.string().datetime().optional(),
  dateFin: z.string().datetime().optional(),
  format: z.enum(["json", "csv"]).optional(),
  siteId: z.string().optional(),
});

/**
 * API Analytics.
 *
 * GET /api/v1/analytics
 *
 * Query params :
 *   - dateDebut : date de début (ISO)
 *   - dateFin : date de fin (ISO)
 *   - format : json (défaut) ou csv
 *   - siteId : filtrer par site
 */
export async function GET(request: Request) {
  const auth = await authenticateSite(request);
  if ("error" in auth) return NextResponse.json({ error: auth.error }, { status: auth.status });

  const { supabase } = auth;
  const { searchParams } = new URL(request.url);
  const parsed = schemaQuery.safeParse({
    dateDebut: searchParams.get("dateDebut") ?? undefined,
    dateFin: searchParams.get("dateFin") ?? undefined,
    format: searchParams.get("format") ?? "json",
    siteId: searchParams.get("siteId") ?? undefined,
  });

  if (!parsed.success) {
    return NextResponse.json({ error: "Paramètres invalides." }, { status: 400 });
  }

  const dateDebut = parsed.data.dateDebut ?? new Date(Date.now() - 30 * 24 * 60 * 60 * 1000).toISOString();
  const dateFin = parsed.data.dateFin ?? new Date().toISOString();

  const { stats, error: statsError } = await compterEvenementsParType(supabase, {
    siteId: parsed.data.siteId,
    dateDebut,
    dateFin,
  });

  if (statsError) {
    return NextResponse.json({ error: "Impossible de calculer les statistiques." }, { status: 500 });
  }

  const { rapport, error: rapportError } = await genererRapportActivite(
    supabase,
    dateDebut,
    dateFin,
    parsed.data.siteId,
  );

  if (rapportError) {
    return NextResponse.json({ error: "Impossible de générer le rapport." }, { status: 500 });
  }

  if (parsed.data.format === "csv") {
    const csv = exporterRapportCSV(rapport);
    return new NextResponse(csv, {
      headers: {
        "Content-Type": "text/csv; charset=utf-8",
        "Content-Disposition": `attachment; filename="rapport_activite_${dateDebut}_${dateFin}.csv"`,
      },
    });
  }

  return NextResponse.json({
    periode: { debut: dateDebut, fin: dateFin },
    stats,
    rapport,
  });
}