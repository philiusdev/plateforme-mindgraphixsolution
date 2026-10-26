import { NextResponse } from "next/server";

import { authenticateSite } from "@/lib/site-auth";
import { declencherSauvegarde, listerSauvegardes } from "@/lib/backup/scheduler";

/**
 * API de sauvegarde.
 *
 * POST /api/v1/backup
 * Body: { type: "complete" | "partielle" }
 */
export async function POST(request: Request) {
  const auth = await authenticateSite(request);
  if ("error" in auth) return NextResponse.json({ error: auth.error }, { status: auth.status });

  const { supabase } = auth;
  const body = await request.json().catch(() => ({}));
  const type = body.type === "partielle" ? "partielle" : "complete";

  const { sauvegardeId, jobId, error } = await declencherSauvegarde(supabase, type);
  if (error) {
    return NextResponse.json({ error }, { status: 500 });
  }

  return NextResponse.json({
    ok: true,
    sauvegardeId,
    jobId,
    type,
    message: "Sauvegarde lancée en arrière-plan.",
  }, { status: 202 });
}

/**
 * Liste les sauvegardes effectuees.
 *
 * GET /api/v1/backup
 */
export async function GET(request: Request) {
  const auth = await authenticateSite(request);
  if ("error" in auth) return NextResponse.json({ error: auth.error }, { status: auth.status });

  const { sauvegardes, error } = await listerSauvegardes(auth.supabase);
  if (error) {
    return NextResponse.json({ error: "Impossible de lister les sauvegardes." }, { status: 500 });
  }

  return NextResponse.json({ sauvegardes, total: sauvegardes.length });
}
