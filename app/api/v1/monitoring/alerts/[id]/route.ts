import { NextResponse } from "next/server";

import { authenticateSite } from "@/lib/site-auth";
import { resoudreAlerte } from "@/lib/monitoring/alerter";

/**
 * Marque une alerte comme résolue.
 *
 * PATCH /api/v1/monitoring/alerts/[id]
 */
export async function PATCH(
  request: Request,
  contexte: { params: Promise<{ id: string }> },
) {
  const auth = await authenticateSite(request);
  if ("error" in auth) return NextResponse.json({ error: auth.error }, { status: auth.status });

  const { id } = await contexte.params;

  const alerteId = Number(id);
  if (!Number.isFinite(alerteId)) {
    return NextResponse.json({ error: "ID d'alerte invalide." }, { status: 400 });
  }

  const { ok, error } = await resoudreAlerte(
    auth.supabase,
    alerteId,
    `site:${auth.siteId}`,
    auth.siteId,
  );
  if (!ok) {
    return NextResponse.json({ error: error ?? "Impossible de résoudre l'alerte." }, { status: 500 });
  }

  return NextResponse.json({ ok: true, message: "Alerte résolue." });
}