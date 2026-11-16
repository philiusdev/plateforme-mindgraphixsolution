import { NextResponse } from "next/server";

import { authenticateSite } from "@/lib/site-auth";
import { serialiserLigneCsv } from "@/lib/admin-csv";

/**
 * Export des données brutes au format JSON ou CSV.
 *
 * GET /api/v1/analytics/export?type=evenements&format=csv
 */
export async function GET(request: Request) {
  const auth = await authenticateSite(request);
  if ("error" in auth) return NextResponse.json({ error: auth.error }, { status: auth.status });

  const { supabase } = auth;
  const { searchParams } = new URL(request.url);
  const type = searchParams.get("type") ?? "evenements";
  const format = searchParams.get("format") ?? "json";

  if (type !== "evenements") {
    return NextResponse.json({ error: "Type d'export non supporté." }, { status: 400 });
  }

  const colonnes = "id,type,site_id,tenant_id,created_at";
  const { data, error } = await supabase
    .from("evenements_analytics")
    .select(colonnes)
    .eq("site_id", auth.siteId)
    .order("created_at", { ascending: false })
    .limit(1000);

  if (error) {
    return NextResponse.json({ error: "Impossible d'exporter les données." }, { status: 500 });
  }

  if (format === "csv") {
    const lignes = [serialiserLigneCsv(colonnes.split(","))];
    for (const row of data ?? []) {
      lignes.push(
        serialiserLigneCsv([row.id, row.type, row.site_id ?? "", row.tenant_id ?? "", row.created_at]),
      );
    }
    return new NextResponse("\uFEFF" + `${lignes.join("\r\n")}`, {
      headers: {
        "Content-Type": "text/csv; charset=utf-8",
        "Content-Disposition": "attachment; filename=evenements_analytics.csv",
        "Cache-Control": "no-store, private",
      },
    });
  }

  return NextResponse.json({ evenements: data ?? [] }, { headers: { "Cache-Control": "no-store, private" } });
}