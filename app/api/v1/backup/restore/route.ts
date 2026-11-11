import { NextResponse } from "next/server";

import { authenticateSite } from "@/lib/site-auth";
import {
  exporterDonneesSite,
  serialiserExport,
} from "@/lib/backup/exporter";

/**
 * API de restauration.
 *
 * POST /api/v1/backup/restore
 *
 * La restauration reste fermee depuis une cle de site : un upsert par `id`
 * peut ecraser la ligne d'un autre espace, et corriger ce risque demande un
 * format d'import qui n'existe pas encore.
 */
export async function POST(request: Request) {
  const auth = await authenticateSite(request);
  if ("error" in auth) return NextResponse.json({ error: auth.error }, { status: auth.status });

  return NextResponse.json(
    { error: "La restauration est réservée à la plateforme." },
    { status: 403 },
  );
}

/**
 * Génère une sauvegarde complète à télécharger.
 *
 * GET /api/v1/backup/restore?action=export
 */
export async function GET(request: Request) {
  const auth = await authenticateSite(request);
  if ("error" in auth) return NextResponse.json({ error: auth.error }, { status: auth.status });

  const { searchParams } = new URL(request.url);
  const action = searchParams.get("action");

  if (action === "export") {
    const exportData = await exporterDonneesSite(auth.supabase, {
      siteId: auth.siteId,
      tenantId: auth.tenantId,
    });
    const json = serialiserExport(exportData);

    return new NextResponse(json, {
      headers: {
        "Content-Type": "application/json; charset=utf-8",
        "Content-Disposition": `attachment; filename="mgs_backup_${exportData.id}.json"`,
        "Cache-Control": "no-store, private",
      },
    });
  }

  return NextResponse.json({ error: "Action inconnue." }, { status: 400 });
}