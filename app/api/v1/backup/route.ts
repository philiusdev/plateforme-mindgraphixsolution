import { NextResponse } from "next/server";

import { authenticateSite } from "@/lib/site-auth";
import { declencherSauvegarde } from "@/lib/backup/scheduler";
import { getAdminClient } from "@/lib/supabase-admin";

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

  const { jobId, error } = await declencherSauvegarde(supabase, type);
  if (error) {
    return NextResponse.json({ error }, { status: 500 });
  }

  return NextResponse.json({
    ok: true,
    sauvegardeId: jobId,
    type,
    message: "Sauvegarde lancée en arrière-plan.",
  }, { status: 202 });
}

/**
 * Liste les sauvegardes effectuées.
 *
 * GET /api/v1/backup
 */
export async function GET() {
  const { listerSauvegardes } = await import("@/lib/backup/scheduler");
  const sauvegardes = listerSauvegardes();
  return NextResponse.json({ sauvegardes, total: sauvegardes.length });
}