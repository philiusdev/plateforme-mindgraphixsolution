import { NextResponse } from "next/server";

import { authenticateSite } from "@/lib/site-auth";
import {
  exporterToutesLesDonnees,
  serialiserExport,
} from "@/lib/backup/exporter";
import { restaurerDonnees, validerExport } from "@/lib/backup/importer";
import { getAdminClient } from "@/lib/supabase-admin";

/**
 * API de restauration.
 *
 * POST /api/v1/backup/restore
 * Body: { exportJson: string } — JSON de l'export à restaurer
 */
export async function POST(request: Request) {
  const auth = await authenticateSite(request);
  if ("error" in auth) return NextResponse.json({ error: auth.error }, { status: auth.status });

  const { supabase } = auth;
  const body = await request.json().catch(() => ({}));
  const exportJson = body.exportJson;

  if (!exportJson || typeof exportJson !== "string") {
    return NextResponse.json({ error: "exportJson requis." }, { status: 400 });
  }

  let exportData: unknown;
  try {
    exportData = JSON.parse(exportJson);
  } catch {
    return NextResponse.json({ error: "JSON invalide." }, { status: 400 });
  }

  if (!validerExport(exportData)) {
    return NextResponse.json({ error: "Structure d'export invalide." }, { status: 400 });
  }

  const { tablesRestaurees, lignesRestaurees, erreurs } =
    await restaurerDonnees(supabase, exportData);

  return NextResponse.json({
    ok: erreurs.length === 0,
    tablesRestaurees,
    lignesRestaurees,
    erreurs,
    message: erreurs.length > 0
      ? "Restauration partielle : certaines tables ont échoué."
      : "Restauration terminée avec succès.",
  });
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
    const supabase = getAdminClient();
    const exportData = await exporterToutesLesDonnees(supabase);
    const json = serialiserExport(exportData);

    return new NextResponse(json, {
      headers: {
        "Content-Type": "application/json; charset=utf-8",
        "Content-Disposition": `attachment; filename="mgs_backup_${exportData.id}.json"`,
      },
    });
  }

  return NextResponse.json({ error: "Action inconnue." }, { status: 400 });
}